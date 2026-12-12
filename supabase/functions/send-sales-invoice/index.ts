// Supabase Edge Function: send-sales-invoice
// Reads Brevo API key strictly on the server (from private_integration_secrets via service_role or BREVO_API_KEY env secret)
// Uses zero external URL imports so both VS Code TypeScript and Deno Edge Runtime compile cleanly.

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => void;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface InvoiceEmailAttachment {
  name: string;
  content: string; // base64
}

interface InvoiceEmailRequest {
  action?: "send" | "verify" | "password_reset" | "login_notification" | "password_credentials";
  apiKeyOverride?: string; // only used when admin clicks "Verify Connection" before saving
  to?: string;
  email?: string;
  redirectTo?: string;
  cc?: string;
  bcc?: string;
  replyTo?: string;
  replyToName?: string;
  senderName?: string;
  senderEmail?: string;
  subject?: string;
  html?: string;
  text?: string;
  invoiceNumber?: string;
  recipientName?: string;
  attachments?: InvoiceEmailAttachment[];
  // Login notification & password credentials metadata
  staffName?: string;
  loginMethod?: string;
  deviceInfo?: string;
  loginTime?: string;
  portalUrl?: string;
  tempPassword?: string;
  mustChangeOnLogin?: boolean;
}

const DEFAULT_PORTAL_URL = "https://sales-execution-analytics.vercel.app";

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getAllowedOrigins(): string[] {
  const extra = (Deno.env.get("ALLOWED_REDIRECT_ORIGINS") || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return [
    DEFAULT_PORTAL_URL,
    "https://penedgelimited.com",
    "https://www.penedgelimited.com",
    ...extra,
  ];
}

function sanitizePortalUrl(raw?: string): string {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_PORTAL_URL;
  try {
    const parsed = new URL(trimmed);
    const origin = parsed.origin.replace(/\/+$/, "");
    if (getAllowedOrigins().includes(origin)) {
      return origin;
    }
  } catch {
    // invalid URL
  }
  return DEFAULT_PORTAL_URL;
}

function sanitizeRedirectUrl(raw?: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return `${DEFAULT_PORTAL_URL}/login?reset=recovery`;
  try {
    const parsed = new URL(trimmed);
    const origin = parsed.origin.replace(/\/+$/, "");
    if (getAllowedOrigins().includes(origin)) {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return `${DEFAULT_PORTAL_URL}/login?reset=recovery`;
}

async function verifyCallerJwt(
  req: Request,
  supabaseUrl: string,
  serviceRoleKey: string
): Promise<{ id: string; email: string } | null> {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) return null;
  const token = match[1].trim();
  if (!token || token === serviceRoleKey) return null;

  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!userRes.ok) return null;
    const userJson = (await userRes.json().catch(() => null)) as {
      id?: string;
      email?: string;
    } | null;
    if (!userJson?.id) return null;
    return {
      id: String(userJson.id),
      email: String(userJson.email || "").trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}

async function isCallerStrictAdmin(
  caller: { id: string; email: string },
  supabaseUrl: string,
  serviceHeaders: Record<string, string>
): Promise<boolean> {
  try {
    const filterParam = caller.email
      ? `or=(auth_user_id.eq.${encodeURIComponent(caller.id)},email.ilike.${encodeURIComponent(caller.email)})`
      : `auth_user_id.eq.${encodeURIComponent(caller.id)}`;
    const res = await fetch(
      `${supabaseUrl}/rest/v1/staff?select=id,is_active,role,assigned_role,auth_user_id,email,user_roles(key,name)&${filterParam}&limit=5`,
      { headers: serviceHeaders }
    );
    if (!res.ok) return false;
    const rows = (await res.json().catch(() => [])) as Array<Record<string, any>>;
    if (!Array.isArray(rows) || rows.length === 0) return false;

    return rows.some((s) => {
      if (s.is_active === false) return false;
      const roleRel = Array.isArray(s.user_roles) ? s.user_roles[0] : s.user_roles;
      const rKey = String(roleRel?.key || "").toLowerCase();
      const rName = String(roleRel?.name || "").toLowerCase();
      const assigned = String(s.assigned_role || "").toLowerCase();
      if (rKey === "hr" || rKey === "human_resources" || assigned === "a0000000-0000-4000-8000-000000000002") {
        return false;
      }
      return (
        rKey === "administrator" ||
        rKey === "admin" ||
        rName.includes("admin") ||
        Number(s.role) === 1 ||
        assigned === "a0000000-0000-4000-8000-000000000001" ||
        assigned === "21d906a9-2842-4f97-a7ca-7345ee70432a"
      );
    });
  } catch {
    return false;
  }
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const payload = (await req.json()) as InvoiceEmailRequest;
    const action = payload.action || "send";

    // Service-role REST credentials to read server-only secret table
    const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const hasServiceRole = Boolean(supabaseUrl && serviceRoleKey);
    const serviceHeaders = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };

    // Enforce authentication & authorization before touching secrets or dispatching mail:
    // - `password_reset` is allowed unauthenticated (Forgot Password) and NEVER returns secrets/links.
    // - `send` and `login_notification` require a verified Supabase user JWT.
    // - `verify` and `password_credentials` require a verified strict Administrator JWT.
    let verifiedCaller: { id: string; email: string } | null = null;
    if (action !== "password_reset") {
      if (!hasServiceRole) {
        return jsonResponse({ success: false, error: "Server authentication is not configured." }, 500);
      }
      verifiedCaller = await verifyCallerJwt(req, supabaseUrl, serviceRoleKey);
      if (!verifiedCaller) {
        return jsonResponse({ success: false, error: "Unauthorized: Valid user session required." }, 401);
      }
      if (action === "verify" || action === "password_credentials") {
        const isAdmin = await isCallerStrictAdmin(verifiedCaller, supabaseUrl, serviceHeaders);
        if (!isAdmin) {
          return jsonResponse(
            { success: false, error: "Forbidden: Only System Administrators can perform this action." },
            403
          );
        }
      }
    }

    // Resolve Brevo API key from:
    // 1. Explicit apiKeyOverride (only during admin "verify" action)
    // 2. private_integration_secrets table in Supabase (service_role only)
    // 3. BREVO_API_KEY Edge Function secret
    let brevoApiKey =
      action === "verify" && payload.apiKeyOverride?.trim()
        ? payload.apiKeyOverride.trim()
        : "";

    let dbSettings: {
      is_enabled?: boolean;
      sender_name?: string;
      sender_email?: string;
      reply_to_rep?: boolean;
      default_bcc_email?: string | null;
    } | null = null;

    if (hasServiceRole) {
      const [secretRows, settingsRows] = await Promise.all([
        !brevoApiKey
          ? fetch(
              `${supabaseUrl}/rest/v1/private_integration_secrets?id=eq.brevo_default&select=brevo_api_key&limit=1`,
              { headers: serviceHeaders }
            )
              .then((r) => (r.ok ? r.json() : []))
              .catch(() => [])
          : Promise.resolve([]),
        fetch(
          `${supabaseUrl}/rest/v1/email_integration_settings?id=eq.brevo_default&select=is_enabled,sender_name,sender_email,reply_to_rep,default_bcc_email&limit=1`,
          { headers: serviceHeaders }
        )
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => []),
      ]);

      const secretRow = Array.isArray(secretRows) ? secretRows[0] : null;
      const settingsRow = Array.isArray(settingsRows) ? settingsRows[0] : null;

      if (!brevoApiKey && secretRow?.brevo_api_key) {
        brevoApiKey = String(secretRow.brevo_api_key).trim();
      }
      if (settingsRow) {
        dbSettings = settingsRow;
      }
    }

    if (!brevoApiKey) {
      brevoApiKey = (Deno.env.get("BREVO_API_KEY") || "").trim();
    }

    // ── ACTION 0: PASSWORD RESET EMAIL VIA BREVO (Server-Side) ──
    if (action === "password_reset") {
      const targetEmail = (payload.email || payload.to || "").trim().toLowerCase();
      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
        return jsonResponse(
          { success: false, error: "Please enter a valid staff email address." },
          200
        );
      }

      if (!hasServiceRole || !brevoApiKey) {
        return jsonResponse(
          {
            success: false,
            fallbackToSupabase: true,
            error: "Brevo password reset is not configured on the server.",
          },
          200
        );
      }

      const redirectUrl = sanitizeRedirectUrl(payload.redirectTo);

      const linkRes = await fetch(
        `${supabaseUrl}/auth/v1/admin/generate_link`,
        {
          method: "POST",
          headers: serviceHeaders,
          body: JSON.stringify({
            type: "recovery",
            email: targetEmail,
            redirect_to: redirectUrl,
          }),
        }
      );

      const linkJson = (await linkRes.json().catch(() => ({}))) as {
        action_link?: string;
        properties?: { action_link?: string };
      };
      const actionLink =
        linkJson?.action_link || linkJson?.properties?.action_link;

      if (!linkRes.ok || !actionLink) {
        // Return generic success message to prevent account enumeration if user doesn't exist in auth.users
        return jsonResponse({
          success: true,
          provider: "Brevo",
          message: `If ${targetEmail} is registered, a password reset link has been sent.`,
        });
      }

      const senderName = (
        dbSettings?.sender_name || "Pen Edge Limited"
      ).trim();
      const senderEmail = (
        dbSettings?.sender_email ||
        Deno.env.get("INVOICE_FROM_EMAIL") ||
        "invoices@penedgelimited.com"
      ).trim();

      const resetHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:28px 14px;background:#f1f5f9;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 18px rgba(15,23,42,0.06);">
    <div style="background:#0b2559;padding:22px 28px;color:#ffffff;">
      <div style="font-size:19px;font-weight:800;letter-spacing:0.04em;">PEN EDGE LIMITED</div>
      <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">Sales Execution Portal • Account Security</div>
    </div>
    <div style="padding:28px;">
      <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">Reset Your Account Password</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">
        We received a request to reset the password for your Pen Edge Sales Execution account (<strong>${escapeHtml(targetEmail)}</strong>). Click the button below to choose a new password:
      </p>
      <div style="margin:24px 0;">
        <a href="${actionLink}" style="display:inline-block;padding:13px 24px;background:#075544;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">
          Set New Password
        </a>
      </div>
      <p style="margin:18px 0 0;font-size:12.5px;line-height:1.5;color:#64748b;">
        If you did not request a password reset, you can safely ignore this email. This recovery link expires automatically for your security.
      </p>
    </div>
    <div style="background:#f8fafc;padding:14px 28px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;text-align:center;">
      Pen Edge Limited • 12a Kudirat Abiola way, Alausa Ikeja, Lagos Nigeria
    </div>
  </div>
</body>
</html>`;

      const resetText = [
        "PEN EDGE LIMITED — PASSWORD RESET",
        "",
        `We received a request to reset the password for ${targetEmail}.`,
        "Open the link below to set your new password:",
        actionLink,
        "",
        "If you did not request this reset, you can ignore this email.",
      ].join("\n");

      const emailPayload = {
        sender: { name: senderName, email: senderEmail },
        to: [{ email: targetEmail }],
        subject: "Reset Your Password — Pen Edge Sales Execution",
        htmlContent: resetHtml,
        textContent: resetText,
        tags: ["password-reset"],
      };

      const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoApiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(emailPayload),
      });

      if (!brevoRes.ok) {
        const errData = (await brevoRes.json().catch(() => ({}))) as {
          message?: string;
        };
        const errMsg = errData?.message || `Brevo returned HTTP ${brevoRes.status}`;
        const isIpBlocked =
          brevoRes.status === 401 ||
          errMsg.toLowerCase().includes("unrecognised ip") ||
          errMsg.toLowerCase().includes("authorised_ips");

        return jsonResponse({
          success: false,
          isIpBlocked,
          fallbackToSupabase: true,
          error: isIpBlocked
            ? "Brevo blocked the server IP address. An Administrator should disable Brevo Authorised IPs or whitelist Supabase Edge Functions."
            : errMsg,
        });
      }

      return jsonResponse({
        success: true,
        provider: "Brevo",
        message: `Password reset link sent to ${targetEmail}.`,
      });
    }

    // ── ACTION 0B: LOGIN SECURITY NOTIFICATION EMAIL VIA BREVO ──
    if (action === "login_notification") {
      const targetEmail = (payload.email || payload.to || "").trim().toLowerCase();
      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
        return jsonResponse({ success: false, error: "Valid recipient email required." }, 200);
      }

      // Only allow sending a login notification for the caller's own email (or by an Admin)
      if (verifiedCaller && verifiedCaller.email && verifiedCaller.email !== targetEmail) {
        const isAdmin = await isCallerStrictAdmin(verifiedCaller, supabaseUrl, serviceHeaders);
        if (!isAdmin) {
          return jsonResponse({ success: false, error: "Forbidden: Cannot dispatch login alerts for another user." }, 403);
        }
      }

      if (!brevoApiKey) {
        return jsonResponse(
          { success: false, error: "Brevo API key is not configured on the server." },
          200
        );
      }

      const senderName = (dbSettings?.sender_name || "Pen Edge Limited").trim();
      const senderEmail = (
        dbSettings?.sender_email ||
        Deno.env.get("INVOICE_FROM_EMAIL") ||
        "invoices@penedgelimited.com"
      ).trim();

      const displayName = (payload.staffName || targetEmail.split("@")[0]).trim();
      const loginMethod = (payload.loginMethod || "Email & Password").trim();
      const deviceInfo = (payload.deviceInfo || "Web Browser").trim();
      const loginTime = (
        payload.loginTime ||
        new Date().toLocaleString("en-NG", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Africa/Lagos",
        })
      ).trim();
      const portalUrl = sanitizePortalUrl(payload.portalUrl);
      const loginUrl = `${portalUrl}/login`;
      const securityUrl = `${portalUrl}/settings?tab=security`;

      const loginHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:28px 14px;background:#f1f5f9;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 18px rgba(15,23,42,0.06);">
    <div style="background:linear-gradient(135deg,#064e3b 0%,#0b2559 100%);padding:22px 28px;color:#ffffff;">
      <div style="font-size:19px;font-weight:800;letter-spacing:0.04em;">PEN EDGE LIMITED</div>
      <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">Sales Execution Portal • Login Security Alert</div>
    </div>
    <div style="padding:28px;">
      <h2 style="margin:0 0 10px;font-size:18px;color:#0f172a;">New Sign-In to Your Account</h2>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">
        Hello <strong>${escapeHtml(displayName)}</strong>, your Pen Edge Sales Execution account (<strong>${escapeHtml(targetEmail)}</strong>) was just signed in.
      </p>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:13px;line-height:1.7;color:#334155;">
        <div><strong>Date &amp; Time:</strong> ${escapeHtml(loginTime)}</div>
        <div><strong>Sign-In Method:</strong> ${escapeHtml(loginMethod)}</div>
        <div><strong>Device / Browser:</strong> ${escapeHtml(deviceInfo)}</div>
      </div>
      <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#475569;">
        If this was you, no action is needed. If you do not recognize this sign-in, please change your password immediately:
      </p>
      <div style="margin:20px 0;">
        <a href="${loginUrl}" style="display:inline-block;padding:11px 22px;background:#075544;color:#ffffff;text-decoration:none;border-radius:8px;font-size:13.5px;font-weight:700;">
          Open Pen Edge Portal
        </a>
        <a href="${securityUrl}" style="display:inline-block;margin-left:10px;padding:11px 18px;background:#f1f5f9;color:#0f172a;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;border:1px solid #cbd5e1;">
          Account Security
        </a>
      </div>
    </div>
    <div style="background:#f8fafc;padding:14px 28px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;text-align:center;">
      Pen Edge Limited • 12a Kudirat Abiola way, Alausa Ikeja, Lagos Nigeria
    </div>
  </div>
</body>
</html>`;

      const loginText = [
        "PEN EDGE LIMITED — LOGIN SECURITY ALERT",
        "",
        `Hello ${displayName},`,
        `Your Pen Edge Sales Execution account (${targetEmail}) was just signed in.`,
        "",
        `Date & Time: ${loginTime}`,
        `Sign-In Method: ${loginMethod}`,
        `Device / Browser: ${deviceInfo}`,
        "",
        `Portal Login: ${loginUrl}`,
        `If this wasn't you, secure your account immediately at: ${securityUrl}`,
      ].join("\n");

      const emailPayload = {
        sender: { name: senderName, email: senderEmail },
        to: [{ email: targetEmail, name: displayName }],
        subject: "New Login Notification — Pen Edge Sales Execution",
        htmlContent: loginHtml,
        textContent: loginText,
        tags: ["login-notification"],
      };

      const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoApiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(emailPayload),
      });

      if (!brevoRes.ok) {
        const errData = (await brevoRes.json().catch(() => ({}))) as { message?: string };
        const errMsg = errData?.message || `Brevo returned HTTP ${brevoRes.status}`;
        const isIpBlocked =
          brevoRes.status === 401 ||
          errMsg.toLowerCase().includes("unrecognised ip") ||
          errMsg.toLowerCase().includes("authorised_ips");

        return jsonResponse({
          success: false,
          isIpBlocked,
          error: isIpBlocked
            ? "Brevo blocked the server IP address. Disable Authorised IPs in Brevo security settings."
            : errMsg,
        });
      }

      return jsonResponse({
        success: true,
        provider: "Brevo",
        message: `Login notification sent to ${targetEmail}.`,
      });
    }

    // ── ACTION 0C: SEND TEMPORARY PASSWORD CREDENTIALS VIA BREVO ──
    if (action === "password_credentials") {
      const targetEmail = (payload.email || payload.to || "").trim().toLowerCase();
      const tempPw = (payload.tempPassword || "").trim();
      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail) || !tempPw) {
        return jsonResponse(
          { success: false, error: "Valid recipient email and temporary password are required." },
          200
        );
      }

      if (!brevoApiKey) {
        return jsonResponse(
          { success: false, error: "Brevo API key is not configured on the server." },
          200
        );
      }

      const senderName = (dbSettings?.sender_name || "Pen Edge Limited").trim();
      const senderEmail = (
        dbSettings?.sender_email ||
        Deno.env.get("INVOICE_FROM_EMAIL") ||
        "invoices@penedgelimited.com"
      ).trim();

      const displayName = (payload.staffName || targetEmail.split("@")[0]).trim();
      const portalUrl = sanitizePortalUrl(payload.portalUrl);
      const loginUrl = `${portalUrl}/login`;
      const securityUrl = `${portalUrl}/settings?tab=security`;
      const mustChange = payload.mustChangeOnLogin !== false;

      const credHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:28px 14px;background:#f1f5f9;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 18px rgba(15,23,42,0.06);">
    <div style="background:#0b2559;padding:22px 28px;color:#ffffff;">
      <div style="font-size:19px;font-weight:800;letter-spacing:0.04em;">PEN EDGE LIMITED</div>
      <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">Sales Execution Portal • Temporary Password Dispatch</div>
    </div>
    <div style="padding:28px;">
      <h2 style="margin:0 0 10px;font-size:18px;color:#0f172a;">Your Account Password Has Been Reset</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
        Hello <strong>${escapeHtml(displayName)}</strong>, an Administrator has reset your Pen Edge Sales Execution account password. Use the credentials below to sign in:
      </p>
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:16px 18px;margin-bottom:18px;font-size:13.5px;line-height:1.8;color:#0f172a;">
        <div><strong>Login Email:</strong> ${escapeHtml(targetEmail)}</div>
        <div><strong>Temporary Password:</strong> <span style="font-family:monospace;font-size:15px;font-weight:800;background:#ecfdf5;color:#065f46;padding:2px 8px;border-radius:6px;">${escapeHtml(tempPw)}</span></div>
      </div>
      ${
        mustChange
          ? `<p style="margin:0 0 18px;font-size:13px;line-height:1.55;color:#92400e;background:#fffbeb;border:1px solid #fde68a;padding:10px 14px;border-radius:8px;">
              <strong>Security Notice:</strong> After signing in, you will be prompted to set your own personal password in Account Settings → Security (${securityUrl}).
            </p>`
          : ""
      }
      <div style="margin:22px 0;">
        <a href="${loginUrl}" style="display:inline-block;padding:12px 24px;background:#075544;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">
          Sign In to Pen Edge Portal
        </a>
      </div>
    </div>
    <div style="background:#f8fafc;padding:14px 28px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;text-align:center;">
      Pen Edge Limited • 12a Kudirat Abiola way, Alausa Ikeja, Lagos Nigeria
    </div>
  </div>
</body>
</html>`;

      const credText = [
        "PEN EDGE LIMITED — PASSWORD RESET CREDENTIALS",
        "",
        `Hello ${displayName},`,
        "Your Pen Edge Sales Execution password has been reset by an Administrator.",
        "",
        `Portal: ${loginUrl}`,
        `Email: ${targetEmail}`,
        `Temporary Password: ${tempPw}`,
        "",
        mustChange
          ? `Please change this temporary password after signing in (${securityUrl}).`
          : "",
      ]
        .filter(Boolean)
        .join("\n");

      const emailPayload = {
        sender: { name: senderName, email: senderEmail },
        to: [{ email: targetEmail, name: displayName }],
        subject: "Your Password Has Been Reset — Pen Edge Sales Execution",
        htmlContent: credHtml,
        textContent: credText,
        tags: ["password-credentials"],
      };

      const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoApiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(emailPayload),
      });

      if (!brevoRes.ok) {
        const errData = (await brevoRes.json().catch(() => ({}))) as { message?: string };
        const errMsg = errData?.message || `Brevo returned HTTP ${brevoRes.status}`;
        const isIpBlocked =
          brevoRes.status === 401 ||
          errMsg.toLowerCase().includes("unrecognised ip") ||
          errMsg.toLowerCase().includes("authorised_ips");

        return jsonResponse({
          success: false,
          isIpBlocked,
          error: isIpBlocked
            ? "Brevo blocked the server IP address. Disable Authorised IPs in Brevo security settings."
            : errMsg,
        });
      }

      return jsonResponse({
        success: true,
        provider: "Brevo",
        message: `Temporary password credentials emailed directly via Brevo to ${targetEmail}.`,
      });
    }

    // ── ACTION 1: VERIFY BREVO CONNECTION (Server-Side) ──
    if (action === "verify") {
      if (!brevoApiKey) {
        return jsonResponse(
          {
            success: false,
            verifiedSenders: [],
            message:
              "No Brevo API key is stored on the server yet. Paste a new v3 API key (xkeysib-...) and save.",
          },
          200
        );
      }

      const [accRes, sendersRes] = await Promise.all([
        fetch("https://api.brevo.com/v3/account", {
          method: "GET",
          headers: {
            "api-key": brevoApiKey,
            Accept: "application/json",
          },
        }),
        fetch("https://api.brevo.com/v3/senders", {
          method: "GET",
          headers: {
            "api-key": brevoApiKey,
            Accept: "application/json",
          },
        }).catch(() => null),
      ]);

      const accData = await accRes.json().catch(() => ({}));
      if (!accRes.ok) {
        return jsonResponse(
          {
            success: false,
            verifiedSenders: [],
            message:
              (accData as { message?: string })?.message ||
              `Brevo rejected the API key (HTTP ${accRes.status}).`,
          },
          200
        );
      }

      let verifiedSenders: Array<{
        id: number;
        name: string;
        email: string;
        active: boolean;
      }> = [];
      if (sendersRes && sendersRes.ok) {
        const sData = await sendersRes.json().catch(() => ({}));
        const rawSenders = Array.isArray(
          (sData as { senders?: unknown[] })?.senders
        )
          ? (sData as { senders: Array<Record<string, unknown>> }).senders
          : [];
        verifiedSenders = rawSenders
          .filter((s) => s && s.email)
          .map((s) => ({
            id: Number(s.id || 0),
            name: String(s.name || "Pen Edge Limited"),
            email: String(s.email),
            active: Boolean(s.active),
          }));
      }

      const plans = Array.isArray((accData as { plan?: unknown[] })?.plan)
        ? (accData as { plan: Array<Record<string, unknown>> }).plan
        : [];
      const primaryPlan = plans[0];

      return jsonResponse({
        success: true,
        companyName:
          (accData as { companyName?: string })?.companyName || undefined,
        accountEmail: (accData as { email?: string })?.email || undefined,
        planType: primaryPlan?.type
          ? String(primaryPlan.type).toUpperCase()
          : "FREE / TRANSACTIONAL",
        credits:
          typeof primaryPlan?.credits === "number" ? primaryPlan.credits : null,
        verifiedSenders,
        message: `Connected to Brevo account ${(accData as { email?: string })?.email || ""
          }${(accData as { companyName?: string })?.companyName
            ? ` (${(accData as { companyName?: string }).companyName})`
            : ""
          }.`,
      });
    }

    // ── ACTION 2: SEND INVOICE EMAIL (Server-Side) ──
    if (dbSettings && dbSettings.is_enabled === false) {
      return jsonResponse(
        {
          success: false,
          error:
            "Invoice email dispatch is currently paused by an Administrator.",
        },
        200
      );
    }

    const toEmail = (payload.to || "").trim();
    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      return jsonResponse(
        {
          success: false,
          error: "A valid recipient email address is required.",
        },
        200
      );
    }

    const senderName =
      (payload.senderName || dbSettings?.sender_name || "Pen Edge Limited").trim();
    const senderEmail = (
      payload.senderEmail ||
      dbSettings?.sender_email ||
      Deno.env.get("INVOICE_FROM_EMAIL") ||
      "invoices@penedgelimited.com"
    ).trim();

    if (!brevoApiKey) {
      return jsonResponse(
        {
          success: false,
          code: "EMAIL_PROVIDER_NOT_CONFIGURED",
          error:
            "No Brevo API key is configured on the server yet. An Administrator can save the key in Settings → Brevo Email (Invoices).",
        },
        200
      );
    }

    const brevoBody: Record<string, unknown> = {
      sender: { name: senderName, email: senderEmail },
      to: [
        {
          email: toEmail,
          name: payload.recipientName || toEmail.split("@")[0],
        },
      ],
      subject:
        payload.subject ||
        `Sales Invoice #${payload.invoiceNumber || ""} — Pen Edge Limited`,
      htmlContent: payload.html || "",
      textContent: payload.text || "",
      tags: ["sales-invoice", `inv-${payload.invoiceNumber || "000"}`],
    };

    const ccEmail = (payload.cc || "").trim();
    if (ccEmail && ccEmail.toLowerCase() !== toEmail.toLowerCase()) {
      brevoBody.cc = [{ email: ccEmail }];
    }

    const bccEmail = (
      payload.bcc ||
      dbSettings?.default_bcc_email ||
      ""
    ).trim();
    if (
      bccEmail &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bccEmail) &&
      bccEmail.toLowerCase() !== toEmail.toLowerCase() &&
      bccEmail.toLowerCase() !== ccEmail.toLowerCase()
    ) {
      brevoBody.bcc = [{ email: bccEmail }];
    }

    if (
      (dbSettings?.reply_to_rep ?? true) &&
      payload.replyTo &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.replyTo.trim())
    ) {
      brevoBody.replyTo = {
        email: payload.replyTo.trim(),
        name: payload.replyToName || senderName,
      };
    }

    if (Array.isArray(payload.attachments) && payload.attachments.length > 0) {
      brevoBody.attachment = payload.attachments.map((a) => ({
        name: a.name,
        content: a.content,
      }));
    }

    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": brevoApiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(brevoBody),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        (data as { message?: string })?.message ||
        `Brevo API returned status ${res.status}. Verify "${senderEmail}" is an active sender in Brevo.`;
      const isIpBlocked =
        errMsg.toLowerCase().includes("unrecognised ip") ||
        errMsg.toLowerCase().includes("authorised_ips");
      return jsonResponse(
        {
          success: false,
          isIpBlocked,
          error: errMsg,
        },
        200
      );
    }

    return jsonResponse({
      success: true,
      provider: "Brevo",
      messageId: (data as { messageId?: string })?.messageId || null,
    });
  } catch (err) {
    return jsonResponse(
      {
        success: false,
        error: err instanceof Error ? err.message : "Unexpected server error",
      },
      200
    );
  }
});
