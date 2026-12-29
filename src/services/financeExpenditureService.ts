import { supabase } from "../lib/supabase";

export type ExpenditureStatus = "pending" | "approved" | "paid" | "rejected";

export interface FinanceExpenditure {
  id: string;
  reference_no: string;
  expense_date: string;
  category: string;
  description: string;
  vendor_name: string | null;
  payment_method: string;
  region: string | null;
  department: string | null;
  amount: number;
  vat_amount: number;
  total_amount: number;
  status: ExpenditureStatus;
  notes: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_by_id: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export const EXPENDITURE_CATEGORIES = [
  "Fuel & Logistics",
  "Salaries & Allowances",
  "Marketing & POSM",
  "Office & Utilities",
  "Rent & Lease",
  "Travel & Field Ops",
  "IT & Software",
  "Maintenance & Repairs",
  "Tax & Regulatory",
  "Bank Charges",
  "Other",
];

export const EXPENDITURE_PAYMENT_METHODS = [
  "Bank Transfer",
  "Cash",
  "Corporate Card",
  "Cheque",
  "Mobile Money",
];

export const EXPENDITURE_DEPARTMENTS = [
  "Sales & Commercial",
  "Trade Marketing",
  "Finance & Accounts",
  "Operations & Logistics",
  "Human Resources",
  "Administration",
];

function mapRow(r: any): FinanceExpenditure {
  return {
    ...r,
    amount: Number(r.amount ?? 0),
    vat_amount: Number(r.vat_amount ?? 0),
    total_amount: Number(r.total_amount ?? 0),
  } as FinanceExpenditure;
}

export async function fetchFinanceExpenditures(): Promise<FinanceExpenditure[]> {
  const { data, error } = await (supabase.from("finance_expenditures") as any)
    .select("*")
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[]).map(mapRow);
}

export async function createFinanceExpenditure(input: {
  expense_date: string;
  category: string;
  description: string;
  vendor_name?: string;
  payment_method: string;
  region?: string;
  department?: string;
  amount: number;
  vat_amount: number;
  status?: ExpenditureStatus;
  notes?: string;
  created_by_id?: string | null;
  created_by_name?: string | null;
}): Promise<FinanceExpenditure> {
  const amount = Math.max(0, Number(input.amount || 0));
  const vat = Math.max(0, Number(input.vat_amount || 0));
  const total = Number((amount + vat).toFixed(2));
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 12);
  const rand = Math.floor(1000 + Math.random() * 9000);
  const reference_no = `EXP-${stamp.slice(0, 6)}-${rand}`;

  const { data, error } = await (supabase.from("finance_expenditures") as any)
    .insert({
      reference_no,
      expense_date: input.expense_date,
      category: input.category,
      description: input.description.trim(),
      vendor_name: input.vendor_name?.trim() || null,
      payment_method: input.payment_method,
      region: input.region?.trim() || null,
      department: input.department?.trim() || null,
      amount,
      vat_amount: vat,
      total_amount: total,
      status: input.status || "pending",
      notes: input.notes?.trim() || null,
      created_by_id: input.created_by_id || null,
      created_by_name: input.created_by_name || null,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return mapRow(data);
}

export async function updateFinanceExpenditureStatus(
  id: string,
  status: ExpenditureStatus,
  actorName?: string | null
): Promise<FinanceExpenditure> {
  const payload: Record<string, any> = {
    status,
    updated_at: new Date().toISOString(),
  };
  if (status === "approved" || status === "paid") {
    payload.approved_by_name = actorName || "Finance Manager";
    payload.approved_at = new Date().toISOString();
  }
  const { data, error } = await (supabase.from("finance_expenditures") as any)
    .update(payload)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return mapRow(data);
}

export async function deleteFinanceExpenditure(id: string): Promise<void> {
  const { error } = await (supabase.from("finance_expenditures") as any)
    .delete()
    .eq("id", id);
  if (error) throw new Error(error.message);
}
