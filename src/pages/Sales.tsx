import { Fragment, useEffect, useMemo, useState, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabase";
import {
  getSales,
  getSaleGroupKey,
  getRelatedSaleItems,
  updateSale,
  deleteSale,
  type Sale,
} from "../services/salesService";
import { getOutlets } from "../services/referenceService";
import {
  getUserScope,
  filterSalesByScope,
  filterOutletsByScope,
  filterStaffByScope,
  isAdminRole,
  isBrandAmbassadorRole,
  isHrRole,
  isTradeMarketingManagerRole,
} from "../services/dataScopeService";
import { NewSaleDialog } from "./sales/NewSaleDialog";
import { PenEdgeInvoiceModal, type InvoiceOutletInfo } from "./sales/PenEdgeInvoiceModal";
import { EmailInvoiceModal } from "./sales/EmailInvoiceModal";
import {
  getSentInvoicesMap,
  loadSentInvoicesMapFromSupabase,
  type SentInvoiceRecord,
} from "../services/invoiceEmailService";
import { addNotification } from "../services/notificationService";
import { formatRoleName } from "../services/messagingService";
import { formatCompactCurrency } from "../services/teamActivityService";
import { TableSkeleton } from "../components/ui/Skeleton";
import { SearchableSelect } from "../components/ui/SearchableSelect";
import { useMinimumLoading } from "../hooks/useMinimumLoading";
import "../sales-tracker.css";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Copy,
  CreditCard,
  DollarSign,
  Download,
  FileText,
  Filter,
  Flame,
  Mail,
  MapPin,
  Package,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Trophy,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";

function getUnitLabel(unitType: number | null) {
  return unitType === 2 ? "Cases" : "Bottles";
}

function getPaymentStatusLabel(status: number | null) {
  if (status === 2) return "Paid";
  if (status === 1) return "Partially Paid";
  return "Credit (Unpaid)";
}

function getPeriodDateRange(periodKey: string): { start: string; end: string } {
  const now = new Date();
  const formatYmd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;

  switch (periodKey) {
    case "today": {
      const todayStr = formatYmd(now);
      return { start: todayStr, end: todayStr };
    }
    case "yesterday": {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = formatYmd(yesterday);
      return { start: yStr, end: yStr };
    }
    case "this_week": {
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day;
      const monday = new Date(now);
      monday.setDate(now.getDate() + diffToMonday);
      return { start: formatYmd(monday), end: formatYmd(now) };
    }
    case "last_week": {
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day - 7;
      const monday = new Date(now);
      monday.setDate(now.getDate() + diffToMonday);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      return { start: formatYmd(monday), end: formatYmd(sunday) };
    }
    case "this_month": {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      return { start: formatYmd(firstDay), end: formatYmd(now) };
    }
    case "last_month": {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
      return { start: formatYmd(firstDay), end: formatYmd(lastDay) };
    }
    case "this_quarter": {
      const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
      const firstDay = new Date(now.getFullYear(), quarterMonth, 1);
      return { start: formatYmd(firstDay), end: formatYmd(now) };
    }
    case "this_year": {
      const firstDay = new Date(now.getFullYear(), 0, 1);
      return { start: formatYmd(firstDay), end: formatYmd(now) };
    }
    default:
      return { start: "", end: "" };
  }
}

export default function Sales() {
  const { staff, role } = useAuth();
  const isBA = isBrandAmbassadorRole(staff, role);
  const isTMM = isTradeMarketingManagerRole(staff, role);
  const canRecordSale = !isTMM && !isHrRole(staff, role);
  const location = useLocation();
  const userScope = useMemo(() => getUserScope(staff, role), [staff, role]);

  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const visibleLoading = useMinimumLoading(loading, 800);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // Reference lists for filter options
  const [outletsList, setOutletsList] = useState<InvoiceOutletInfo[]>([]);
  const [allOutletsForInvoices, setAllOutletsForInvoices] = useState<InvoiceOutletInfo[]>([]);
  const [staffList, setStaffList] = useState<
    { id: string; name: string; role_key?: string; role_name?: string; region?: string }[]
  >([]);

  // View mode switcher: Complete Overview | Visual Tracker & Charts | Transaction Ledger
  const [viewMode, setViewMode] = useState<"complete" | "tracker" | "ledger">(() =>
    isBA ? "ledger" : location.pathname.includes("/tracker") ? "tracker" : "complete"
  );

  useEffect(() => {
    if (isBA) {
      setViewMode("ledger");
    } else if (location.pathname.includes("/tracker")) {
      setViewMode("tracker");
    } else if (location.pathname === "/sales") {
      setViewMode("complete");
    }
  }, [isBA, location.pathname]);

  // Chart state
  const [chartMetric, setChartMetric] = useState<"revenue" | "units">("revenue");
  const [hoveredTimelineBar, setHoveredTimelineBar] = useState<number | null>(null);

  // Filter state
  const [statusTab, setStatusTab] = useState<"all" | "paid" | "partial" | "unpaid">("all");
  const [outletFilter, setOutletFilter] = useState("all");
  const [repFilter, setRepFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [search, setSearch] = useState("");

  // Pagination & multi-item expand state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [expandedTxnKey, setExpandedTxnKey] = useState<string | null>(null);

  // Dialogs & Modals
  const [newSaleOpen, setNewSaleOpen] = useState(false);
  const [newSaleSuccess, setNewSaleSuccess] = useState("");
  const [selectedSaleDetail, setSelectedSaleDetail] = useState<Sale | null>(null);
  const [emailingSale, setEmailingSale] = useState<Sale | null>(null);
  const [sentInvoicesMap, setSentInvoicesMap] = useState<Record<string, SentInvoiceRecord>>(
    () => getSentInvoicesMap()
  );
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  // Admin role check (Admin can edit/delete ALL users' sales records; non-admin users can edit ONLY their own recorded sales with a reason)
  const isAdmin = useMemo(() => isAdminRole(staff, role), [role, staff]);

  const isOwnSaleRecord = useCallback(
    (sale: Sale | null | undefined): boolean => {
      if (!sale || !staff) return false;
      if (sale.staff_id && staff.id && sale.staff_id === staff.id) {
        return true;
      }
      const saleStaffName = (sale.staff || "").trim().toLowerCase();
      const myStaffName = (staff.name || "").trim().toLowerCase();
      return Boolean(saleStaffName && myStaffName && saleStaffName === myStaffName);
    },
    [staff]
  );

  const canUserEditSale = useCallback(
    (sale: Sale | null | undefined): boolean => {
      if (!sale) return false;
      return isAdmin || isOwnSaleRecord(sale);
    },
    [isAdmin, isOwnSaleRecord]
  );

  // Edit Sale modal state (unified single & multi-line transaction editor)
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [editReasonError, setEditReasonError] = useState("");
  const [editFormData, setEditFormData] = useState<{
    saleDate: string;
    outlet: string;
    items: {
      id: string;
      drinkType: string;
      quantity: number;
      unitType: number;
      totalAmount: number;
    }[];
    amountPaid: number;
    editReasonCategory: string;
    editReasonText: string;
    notes: string;
  }>({
    saleDate: "",
    outlet: "",
    items: [],
    amountPaid: 0,
    editReasonCategory: "Payment Settlement Update",
    editReasonText: "",
    notes: "",
  });

  const editAggregateTotal = useMemo(
    () => editFormData.items.reduce((sum, item) => sum + Number(item.totalAmount || 0), 0),
    [editFormData.items]
  );

  const handleOpenEditSale = (sale: Sale) => {
    if (!canUserEditSale(sale)) {
      alert("You can only edit sales transactions that you recorded yourself. Only Administrators can edit all users' sales records.");
      return;
    }
    const related = getRelatedSaleItems(sale, sales);
    const primary = related[0] || sale;
    const totalPaid = related.reduce((sum, item) => sum + Number(item.amount_paid || 0), 0);

    setEditReasonError("");
    setEditingSale(primary);
    setEditFormData({
      saleDate: primary.sale_date || new Date().toISOString().split("T")[0],
      outlet: primary.outlet || "",
      items: related.map((item) => ({
        id: item.id,
        drinkType: item.drink_type || "",
        quantity: Math.max(1, Number(item.quantity || 1)),
        unitType: item.unit_type === 2 ? 2 : 1,
        totalAmount: Number(item.total_amount || 0),
      })),
      amountPaid: totalPaid,
      editReasonCategory: "Payment Settlement Update",
      editReasonText: "",
      notes: primary.notes || "",
    });
  };

  const handleUpdateEditLineItem = (
    idx: number,
    patch: Partial<{ drinkType: string; quantity: number; unitType: number; totalAmount: number }>
  ) => {
    setEditFormData((prev) => {
      const prevAggregate = prev.items.reduce((s, it) => s + Number(it.totalAmount || 0), 0);
      const wasFullyPaid = prevAggregate > 0 && prev.amountPaid === prevAggregate;

      const nextItems = prev.items.map((item, i) => {
        if (i !== idx) return item;
        if (patch.quantity !== undefined && patch.totalAmount === undefined) {
          const nextQty = Math.max(1, patch.quantity);
          const prevUnitPrice = item.quantity > 0 ? item.totalAmount / item.quantity : 0;
          const nextTotal =
            prevUnitPrice > 0 ? Math.round(prevUnitPrice * nextQty) : item.totalAmount;
          return { ...item, ...patch, quantity: nextQty, totalAmount: nextTotal };
        }
        return { ...item, ...patch };
      });

      const nextAggregate = nextItems.reduce((s, it) => s + Number(it.totalAmount || 0), 0);
      return {
        ...prev,
        items: nextItems,
        amountPaid: wasFullyPaid ? nextAggregate : prev.amountPaid,
      };
    });
  };

  const handleSaveEditSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSale || !canUserEditSale(editingSale)) return;

    const cleanReason = editFormData.editReasonText.trim();
    if (!cleanReason || cleanReason.length < 4) {
      setEditReasonError("Please provide a clear reason for updating this sales record (at least 4 characters).");
      return;
    }

    if (editFormData.items.length === 0) {
      setEditReasonError("At least one line item is required.");
      return;
    }

    setEditReasonError("");
    setIsSubmittingEdit(true);
    try {
      const editorName = staff?.name || "Staff Member";
      const editorBadge = isAdmin && !isOwnSaleRecord(editingSale) ? `${editorName} (Admin)` : editorName;
      const timestampLabel = new Date().toLocaleString("en-NG", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      const auditStamp = `[Edited ${timestampLabel} by ${editorBadge} — ${editFormData.editReasonCategory}: ${cleanReason}]`;
      const baseNotes = (editFormData.notes || "").trim();
      const combinedNotes = baseNotes
        ? `${baseNotes} | ${auditStamp}`
        : auditStamp;

      // Distribute combined amountPaid sequentially across all line items (mirrors createMultipleSales)
      let remainingPaid = Math.max(0, editFormData.amountPaid);
      const itemUpdates = editFormData.items.map((item) => {
        const lineTotal = Math.max(0, Number(item.totalAmount || 0));
        const itemPaid = Math.min(lineTotal, remainingPaid);
        remainingPaid = Math.max(0, remainingPaid - itemPaid);
        const itemBalance = Math.max(0, lineTotal - itemPaid);
        const itemPaymentStatus =
          itemPaid >= lineTotal && lineTotal > 0 ? 2 : itemPaid > 0 ? 1 : 0;

        return {
          id: item.id,
          patch: {
            sale_date: editFormData.saleDate,
            outlet: editFormData.outlet,
            drink_type: item.drinkType.trim(),
            quantity: Math.max(1, Number(item.quantity || 1)),
            unit_type: item.unitType === 2 ? 2 : 1,
            total_amount: lineTotal,
            amount_paid: itemPaid,
            balance: itemBalance,
            payment_status: itemPaymentStatus,
            notes: combinedNotes,
          },
        };
      });

      await Promise.all(itemUpdates.map((u) => updateSale(u.id, u.patch)));

      const patchMap = new Map(itemUpdates.map((u) => [u.id, u.patch]));
      setSales((prev) =>
        prev.map((s) => {
          const patch = patchMap.get(s.id);
          return patch ? { ...s, ...patch } : s;
        })
      );

      const refLabel = getSaleGroupKey(editingSale) || editingSale.id;
      const itemsSummary =
        editFormData.items.length === 1
          ? editFormData.items[0].drinkType
          : `${editFormData.items.length} items`;

      addNotification({
        title: `✏️ Sale Updated (${refLabel})`,
        message: `${editorBadge} updated ${editFormData.outlet} (${itemsSummary}). Reason: ${editFormData.editReasonCategory} — ${cleanReason}`,
        type: "sale",
        priority: isAdmin ? "normal" : "high",
        sender: editorName,
        senderId: staff?.id,
        targetRole: isAdmin ? undefined : "administrator",
        recipientId: isAdmin ? staff?.id : undefined,
        link: "/sales",
        actionLabel: "Review Sale",
        category: "SALE EDIT",
      });

      setNewSaleSuccess(
        `Sale record ${refLabel} (${itemsSummary}) updated successfully (Reason logged: ${editFormData.editReasonCategory}).`
      );
      setTimeout(() => setNewSaleSuccess(""), 6000);
      setEditingSale(null);
    } catch (err: any) {
      console.error("Failed to update sale:", err);
      setEditReasonError(err?.message || "Failed to update sale record.");
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  const handleDeleteSale = async (sale: Sale) => {
    if (!isAdmin) {
      alert("Only administrators can delete sales.");
      return;
    }
    const ref = sale.reference || sale.transaction_id || sale.id;
    if (
      !window.confirm(
        `Are you sure you want to delete this sale transaction (Ref: ${ref})? This action cannot be undone.`
      )
    ) {
      return;
    }
    try {
      await deleteSale(sale.id);
      setSales((prev) => prev.filter((s) => s.id !== sale.id));
      if (selectedSaleDetail?.id === sale.id) {
        setSelectedSaleDetail(null);
      }
    } catch (err) {
      console.error("Failed to delete sale:", err);
      alert("Failed to delete sale.");
    }
  };

  // Load reference data
  useEffect(() => {
    void loadSentInvoicesMapFromSupabase().then(setSentInvoicesMap);

    void getOutlets()
      .then((data) => {
        const toInvoiceOutlet = (o: (typeof data)[number]): InvoiceOutletInfo => ({
          id: o.id,
          name: o.name,
          address: o.address,
          lga: o.lga,
          region_id: o.region_id,
          state: o.state,
          contact_person_name: o.contact_person_name,
          contact_person_phone: o.contact_person_phone,
          contact_person_email: o.contact_person_email,
        });
        setAllOutletsForInvoices(data.map(toInvoiceOutlet));
        const scopedOutlets = filterOutletsByScope(data, userScope);
        setOutletsList(scopedOutlets.map(toInvoiceOutlet));
      })
      .catch((err) => {
        console.warn("Could not load outlets reference for filters:", err);
      });

    void supabase
      .from("staff")
      .select("id, name, region, assigned_regions, assigned_role, user_roles ( key, name )")
      .order("name")
      .then(({ data, error }) => {
        if (!error && data) {
          const scopedStaffList = filterStaffByScope(data as any[], userScope);
          setStaffList(
            scopedStaffList.map((s: any) => {
              const roleRel = s.user_roles
                ? Array.isArray(s.user_roles)
                  ? s.user_roles[0]
                  : s.user_roles
                : null;
              return {
                id: s.id,
                name: s.name,
                role_key: (roleRel?.key ?? s.assigned_role ?? "").toLowerCase(),
                role_name: roleRel?.name ?? s.assigned_role,
                region: s.region,
              };
            })
          );
        }
      });
  }, [userScope]);

  // Main loader
  const loadSales = useCallback(
    async (isManual = false) => {
      try {
        if (isManual) setRefreshing(true);
        else setLoading(true);
        setError("");

        const data = await getSales(startDate || undefined, endDate || undefined);
        const scoped = filterSalesByScope((data as Sale[]) || [], userScope);
        setSales(scoped);
      } catch (err: unknown) {
        console.error(err);
        setError(err instanceof Error ? err.message : "Unable to load sales ledger.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [startDate, endDate, userScope]
  );

  // Auto-subscribe to changes and periodic sync
  useEffect(() => {
    void loadSales(false);

    const channel = supabase
      .channel("sales-live-ledger-updates")
      .on("postgres_changes", { event: "*", schema: "public", table: "sales" }, () =>
        void loadSales(true)
      )
      .subscribe();

    const refreshInterval = window.setInterval(() => void loadSales(true), 35_000);

    return () => {
      window.clearInterval(refreshInterval);
      void supabase.removeChannel(channel);
    };
  }, [loadSales]);

  // Derived options for dropdown filters
  const outletsOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    outletsList.forEach((o) => {
      if (o.id && o.name) map.set(o.id, { id: o.id, name: o.name });
    });
    sales.forEach((s) => {
      if (s.outlet_id && s.outlet && !map.has(s.outlet_id)) {
        map.set(s.outlet_id, { id: s.outlet_id, name: s.outlet });
      } else if (s.outlet && !s.outlet_id && !map.has(s.outlet)) {
        map.set(s.outlet, { id: s.outlet, name: s.outlet });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [outletsList, sales]);

  const repsOptions = useMemo(() => {
    const repRoleKeys = new Set(["brand_ambassador", "vsr", "sales_executive"]);
    const map = new Map<string, { id: string; name: string; role_name?: string }>();

    staffList.forEach((s) => {
      if (repRoleKeys.has(s.role_key || "")) {
        map.set(s.id, {
          id: s.id,
          name: s.name,
          role_name: formatRoleName(s.role_key || s.role_name || ""),
        });
      }
    });

    sales.forEach((s) => {
      if (
        s.staff_role &&
        repRoleKeys.has(s.staff_role.toLowerCase()) &&
        s.staff_id &&
        s.staff &&
        !map.has(s.staff_id)
      ) {
        map.set(s.staff_id, {
          id: s.staff_id,
          name: s.staff,
          role_name: formatRoleName(s.staff_role),
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [staffList, sales]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    outletsList.forEach((o) => {
      if (o.region_id) set.add(o.region_id);
      if (o.state) set.add(o.state);
    });
    staffList.forEach((s) => {
      if (s.region) set.add(s.region);
    });
    sales.forEach((s) => {
      if (s.outlet_region) set.add(s.outlet_region);
      if (s.staff_region) set.add(s.staff_region);
      if (s.outlet_state) set.add(s.outlet_state);
    });
    return Array.from(set).filter(Boolean).sort();
  }, [outletsList, staffList, sales]);

  // Handle period change
  function handlePeriodChange(newPeriod: string) {
    setPeriodFilter(newPeriod);
    if (newPeriod === "all") {
      setStartDate("");
      setEndDate("");
    } else {
      const bounds = getPeriodDateRange(newPeriod);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
    }
  }

  // Clear all filters
  function handleClearFilters() {
    setStatusTab("all");
    setOutletFilter("all");
    setRepFilter("all");
    setPeriodFilter("all");
    setRegionFilter("all");
    setStartDate("");
    setEndDate("");
    setSearch("");
    setCurrentPage(1);
  }

  // Reset pagination to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, outletFilter, repFilter, regionFilter, periodFilter, startDate, endDate, search]);

  // Active filter count (avoid double-counting periodFilter + its derived startDate/endDate)
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (statusTab !== "all") count++;
    if (outletFilter !== "all") count++;
    if (repFilter !== "all") count++;
    if (periodFilter !== "all") count++;
    else if (startDate || endDate) count++;
    if (regionFilter !== "all") count++;
    if (search.trim()) count++;
    return count;
  }, [statusTab, outletFilter, repFilter, periodFilter, regionFilter, startDate, endDate, search]);

  // Base filtering engine (all filters EXCEPT statusTab so status tabs stay in sync with active filters)
  const baseFilteredSales = useMemo(() => {
    return sales.filter((sale) => {
      // 1. Outlet
      if (outletFilter !== "all") {
        if (sale.outlet_id !== outletFilter && sale.outlet !== outletFilter) return false;
      }

      // 2. Rep
      if (repFilter !== "all") {
        if (sale.staff_id !== repFilter && sale.staff !== repFilter) return false;
      }

      // 3. Region
      if (regionFilter !== "all") {
        const matchReg =
          sale.outlet_region === regionFilter ||
          sale.staff_region === regionFilter ||
          sale.outlet_state === regionFilter;
        if (!matchReg) return false;
      }

      // 4. Date Range
      if (startDate && sale.sale_date && sale.sale_date < startDate) return false;
      if (endDate && sale.sale_date && sale.sale_date > endDate) return false;

      // 5. Search text
      if (search.trim()) {
        const query = search.toLowerCase();
        const haystack = [
          sale.id,
          sale.reference,
          sale.transaction_id,
          sale.staff,
          sale.outlet,
          sale.drink_type,
          sale.outlet_region,
          sale.staff_region,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [sales, outletFilter, repFilter, regionFilter, startDate, endDate, search]);

  // Filtering engine with Status Tab applied
  const filteredSales = useMemo(() => {
    if (statusTab === "all") return baseFilteredSales;
    return baseFilteredSales.filter((sale) => {
      const total = Number(sale.total_amount ?? 0);
      const paid = Number(sale.amount_paid ?? 0);
      const bal = Math.max(0, Number(sale.balance ?? total - paid));
      const isPaid = paid >= total || bal <= 0;
      const isPartial = paid > 0 && bal > 0;

      if (statusTab === "paid") return isPaid;
      if (statusTab === "partial") return isPartial;
      return !isPaid && !isPartial;
    });
  }, [baseFilteredSales, statusTab]);

  // Aggregate calculations for filtered set
  const totalGrossRevenue = useMemo(() => {
    return filteredSales.reduce((sum, s) => sum + Number(s.total_amount ?? 0), 0);
  }, [filteredSales]);

  const totalUnitsDistributed = useMemo(() => {
    return filteredSales.reduce((sum, s) => sum + Number(s.quantity ?? 0), 0);
  }, [filteredSales]);

  const casesCount = useMemo(() => {
    return filteredSales
      .filter((s) => s.unit_type === 2)
      .reduce((sum, s) => sum + Number(s.quantity ?? 0), 0);
  }, [filteredSales]);

  const bottlesCount = useMemo(() => {
    return filteredSales
      .filter((s) => s.unit_type !== 2)
      .reduce((sum, s) => sum + Number(s.quantity ?? 0), 0);
  }, [filteredSales]);

  const totalCashRealized = useMemo(() => {
    return filteredSales.reduce((sum, s) => sum + Number(s.amount_paid ?? 0), 0);
  }, [filteredSales]);

  const totalTradeReceivables = useMemo(() => {
    return filteredSales.reduce((sum, s) => {
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      return sum + bal;
    }, 0);
  }, [filteredSales]);

  const pendingCreditStoresCount = useMemo(() => {
    const stores = new Set<string>();
    filteredSales.forEach((s) => {
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      if (bal > 0) {
        const key = (s.outlet_id || s.outlet || s.id).toLowerCase();
        stores.add(key);
      }
    });
    return stores.size;
  }, [filteredSales]);

  const overallCollectionRate = totalGrossRevenue > 0
    ? Math.min(100, Math.round((totalCashRealized / totalGrossRevenue) * 100))
    : 0;

  const averageOrderValue = filteredSales.length > 0
    ? Math.round(totalGrossRevenue / filteredSales.length)
    : 0;

  const averageUnitsPerOrder = filteredSales.length > 0
    ? Math.round((totalUnitsDistributed / filteredSales.length) * 10) / 10
    : 0;

  const uniqueActiveOutlets = useMemo(() => {
    return new Set(filteredSales.map((s) => s.outlet || s.outlet_id).filter(Boolean)).size;
  }, [filteredSales]);

  const totalActiveDaysCount = useMemo(() => {
    return new Set(
      filteredSales
        .map((s) => s.sale_date || (s.created_at ? s.created_at.split("T")[0] : ""))
        .filter(Boolean)
    ).size;
  }, [filteredSales]);

  const uniqueActiveRepsCount = useMemo(() => {
    return new Set(
      filteredSales
        .map((s) => (s.staff_id || s.staff || "").trim().toLowerCase())
        .filter(Boolean)
    ).size;
  }, [filteredSales]);

  // Status breakdown counts (scoped to active non-status filters)
  const paidCount = useMemo(() => {
    return baseFilteredSales.filter((s) => {
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      return bal <= 0 || paid >= total;
    }).length;
  }, [baseFilteredSales]);

  const partialCount = useMemo(() => {
    return baseFilteredSales.filter((s) => {
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      return paid > 0 && bal > 0;
    }).length;
  }, [baseFilteredSales]);

  const unpaidCount = useMemo(() => {
    return baseFilteredSales.filter((s) => {
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));
      return paid === 0 && bal > 0;
    }).length;
  }, [baseFilteredSales]);

  // ── ADVANCED ANALYTICS COMPUTATIONS FOR CHARTS ──

  // 1. Timeline Velocity Data (Grouped chronologically by date)
  const timelineData = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        displayDate: string;
        revenue: number;
        units: number;
        paid: number;
        balance: number;
        count: number;
      }
    >();

    filteredSales.forEach((s) => {
      const rawDate = s.sale_date || (s.created_at ? s.created_at.split("T")[0] : "Recent");
      if (!map.has(rawDate)) {
        let display = rawDate;
        try {
          const d = new Date(rawDate);
          display = d.toLocaleDateString("en-NG", { month: "short", day: "numeric" });
        } catch {
          display = rawDate;
        }

        map.set(rawDate, {
          date: rawDate,
          displayDate: display,
          revenue: 0,
          units: 0,
          paid: 0,
          balance: 0,
          count: 0,
        });
      }

      const item = map.get(rawDate)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
      item.paid += Number(s.amount_paid ?? 0);
      item.balance += Number(s.balance ?? 0);
      item.count += 1;
    });

    const sorted = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
    return sorted.slice(-14); // Keep last 14 active days for sharp, clean timeline rendering
  }, [filteredSales]);

  // 2. Beverage Product Contribution Breakdown
  const productContribution = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        revenue: number;
        units: number;
        cases: number;
        bottles: number;
        count: number;
      }
    >();

    filteredSales.forEach((s) => {
      const name = s.drink_type || "Premium Beverage";
      if (!map.has(name)) {
        map.set(name, {
          name,
          revenue: 0,
          units: 0,
          cases: 0,
          bottles: 0,
          count: 0,
        });
      }
      const item = map.get(name)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
      if (s.unit_type === 2) item.cases += Number(s.quantity ?? 0);
      else item.bottles += Number(s.quantity ?? 0);
      item.count += 1;
    });

    const sorted = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
    const totalRev = totalGrossRevenue || 1;

    return sorted.map((p, idx) => ({
      ...p,
      sharePct: Math.round((p.revenue / totalRev) * 100),
      rank: idx + 1,
    }));
  }, [filteredSales, totalGrossRevenue]);

  // 3. Payment Settlement Donut Breakdown
  const paymentSettlementMix = useMemo(() => {
    let cashTotal = 0;
    let transferTotal = 0;
    let posTotal = 0;
    let creditTotal = 0;

    filteredSales.forEach((s) => {
      const paid = Number(s.amount_paid ?? 0);
      const bal = Number(s.balance ?? 0);
      const method = Number(s.payment_method ?? 1);

      if (method === 1) cashTotal += paid;
      else if (method === 2) transferTotal += paid;
      else if (method === 3) posTotal += paid;
      else cashTotal += paid;

      creditTotal += bal;
    });

    const gross = totalGrossRevenue || 1;
    return [
      { label: "Cash on Delivery", amount: cashTotal, pct: Math.round((cashTotal / gross) * 100), color: "#10b981", icon: DollarSign },
      { label: "Bank Transfer", amount: transferTotal, pct: Math.round((transferTotal / gross) * 100), color: "#0284c7", icon: CreditCard },
      { label: "POS Terminal", amount: posTotal, pct: Math.round((posTotal / gross) * 100), color: "#8b5cf6", icon: Wallet },
      { label: "Credit Receivables", amount: creditTotal, pct: Math.round((creditTotal / gross) * 100), color: "#f59e0b", icon: AlertCircle },
    ];
  }, [filteredSales, totalGrossRevenue]);

  // 4. Regional Territory Sales Distribution
  const regionalDistribution = useMemo(() => {
    const map = new Map<
      string,
      {
        region: string;
        revenue: number;
        units: number;
        outlets: Set<string>;
      }
    >();

    filteredSales.forEach((s) => {
      const reg = s.outlet_region || s.staff_region || s.outlet_state || "National Direct";
      if (!map.has(reg)) {
        map.set(reg, {
          region: reg,
          revenue: 0,
          units: 0,
          outlets: new Set(),
        });
      }
      const item = map.get(reg)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
      const outKey = s.outlet || s.outlet_id;
      if (outKey) item.outlets.add(outKey);
    });

    const totalRev = totalGrossRevenue || 1;
    return Array.from(map.values())
      .map((r) => ({
        region: r.region,
        revenue: r.revenue,
        units: r.units,
        outletsCount: r.outlets.size,
        sharePct: Math.round((r.revenue / totalRev) * 100),
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [filteredSales, totalGrossRevenue]);

  // 5. Sales Representatives Execution Leaderboard
  const repLeaderboard = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        role: string;
        revenue: number;
        units: number;
        paid: number;
        count: number;
      }
    >();

    filteredSales.forEach((s) => {
      const repName = s.staff || "Direct Sales Rep";
      if (!map.has(repName)) {
        map.set(repName, {
          name: repName,
          role: s.staff_role ? formatRoleName(s.staff_role) : "Representative",
          revenue: 0,
          units: 0,
          paid: 0,
          count: 0,
        });
      }
      const item = map.get(repName)!;
      item.revenue += Number(s.total_amount ?? 0);
      item.units += Number(s.quantity ?? 0);
      item.paid += Number(s.amount_paid ?? 0);
      item.count += 1;
    });

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6)
      .map((r, idx) => ({
        ...r,
        collectionRate: r.revenue > 0 ? Math.min(100, Math.round((r.paid / r.revenue) * 100)) : 0,
        rank: idx + 1,
      }));
  }, [filteredSales]);

  // Group filtered line items by transaction so multi-item sales appear as 1 unified record
  const groupedTransactions = useMemo(() => {
    const map = new Map<
      string,
      {
        groupKey: string;
        primary: Sale;
        items: Sale[];
        totalAmount: number;
        amountPaid: number;
        balance: number;
      }
    >();

    filteredSales.forEach((s) => {
      const key = getSaleGroupKey(s);
      const total = Number(s.total_amount ?? 0);
      const paid = Number(s.amount_paid ?? 0);
      const bal = Math.max(0, Number(s.balance ?? total - paid));

      if (!map.has(key)) {
        map.set(key, {
          groupKey: key,
          primary: s,
          items: [s],
          totalAmount: total,
          amountPaid: paid,
          balance: bal,
        });
      } else {
        const entry = map.get(key)!;
        entry.items.push(s);
        entry.totalAmount += total;
        entry.amountPaid += paid;
        entry.balance += bal;
      }
    });

    // Sort items within each group by line-item suffix (-1, -2, -3)
    map.forEach((entry) => {
      if (entry.items.length > 1) {
        entry.items.sort((a, b) => {
          const ma = (a.reference || "").trim().match(/-(\d+)$/);
          const mb = (b.reference || "").trim().match(/-(\d+)$/);
          return (ma ? Number(ma[1]) : 0) - (mb ? Number(mb[1]) : 0);
        });
        entry.primary = entry.items[0];
      }
    });

    return Array.from(map.values());
  }, [filteredSales]);

  // Pagination calculations (by unified invoice/transaction)
  const totalSalesCount = groupedTransactions.length;
  const totalPages = Math.max(1, Math.ceil(totalSalesCount / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const startRecord = totalSalesCount === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endRecord = Math.min(safeCurrentPage * pageSize, totalSalesCount);

  const paginatedTransactions = useMemo(() => {
    const from = (safeCurrentPage - 1) * pageSize;
    return groupedTransactions.slice(from, from + pageSize);
  }, [groupedTransactions, safeCurrentPage, pageSize]);

  // Copy reference ID handler
  const handleCopyReference = (refText: string) => {
    void navigator.clipboard.writeText(refText);
    setCopiedRef(refText);
    setTimeout(() => setCopiedRef(null), 2500);
  };

  // Export filtered CSV handler
  const handleExportCSV = () => {
    if (filteredSales.length === 0) return;

    const headers = [
      "Reference",
      "Transaction ID",
      "Sale Date",
      "Retail Outlet",
      "Region / Territory",
      "Beverage Product",
      "Unit Type",
      "Quantity",
      "Total Amount (NGN)",
      "Amount Paid (NGN)",
      "Balance Due (NGN)",
      "Payment Status",
      "Sales Representative",
    ];

    const rows = filteredSales.map((s) => [
      `"${s.reference || s.id}"`,
      `"${s.transaction_id || "-"}"`,
      `"${s.sale_date || s.created_at || "-"}"`,
      `"${(s.outlet || "Unknown").replace(/"/g, '""')}"`,
      `"${s.outlet_region || s.outlet_state || "National"}"`,
      `"${(s.drink_type || "Beverage").replace(/"/g, '""')}"`,
      `"${getUnitLabel(s.unit_type)}"`,
      s.quantity ?? 0,
      s.total_amount ?? 0,
      s.amount_paid ?? 0,
      s.balance ?? 0,
      `"${getPaymentStatusLabel(s.payment_status)}"`,
      `"${(s.staff || "Rep").replace(/"/g, '""')}"`,
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `penedge_sales_tracker_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      maximumFractionDigits: 0,
    }).format(value);
  };

  const formatDate = (value: string | null) => {
    if (!value) return "-";
    try {
      return new Date(value).toLocaleDateString("en-NG", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    } catch {
      return value;
    }
  };

  // Compute SVG max dimensions for timeline chart
  const maxTimelineMetric = useMemo(() => {
    if (timelineData.length === 0) return 100;
    const maxVal = Math.max(
      ...timelineData.map((d) => (chartMetric === "revenue" ? d.revenue : d.units))
    );
    return maxVal > 0 ? maxVal : 100;
  }, [timelineData, chartMetric]);

  return (
    <div className="page sales-ledger-page">
      {/* ── 1. Modern Command Header & Mode Switcher ── */}
      <div className="sales-command-header">
        <div className="sales-title-block">
          <div className="sales-title-icon">
            <BarChart3 size={24} />
          </div>
          <div>
            <div className="sales-title-row">
              <h2>Sales Execution & Commercial Tracker</h2>
              <span className="live-ledger-pill">
                <span className="live-pulse-dot" />
                {sales.length} Invoices Synchronized
              </span>
            </div>
            <p className="sales-subtitle">
              Live commercial performance analytics, beverage volume velocity, retailer settlements & ledger audit
            </p>
          </div>
        </div>

        <div className="sales-header-actions">
          {/* View Mode Switcher Pills (Hidden for BA roles — transactions & filters only) */}
          {!isBA && (
            <div className="view-mode-pill-group">
              <button
                type="button"
                className={`view-mode-btn ${viewMode === "complete" ? "mode-active" : ""}`}
                onClick={() => setViewMode("complete")}
                title="View full charts and transaction ledger"
              >
                <Sparkles size={13} />
                <span>Complete View</span>
              </button>
              <button
                type="button"
                className={`view-mode-btn ${viewMode === "tracker" ? "mode-active" : ""}`}
                onClick={() => setViewMode("tracker")}
                title="Focus on KPI summaries and visual charts"
              >
                <BarChart3 size={13} />
                <span>KPI Charts</span>
              </button>
              <button
                type="button"
                className={`view-mode-btn ${viewMode === "ledger" ? "mode-active" : ""}`}
                onClick={() => setViewMode("ledger")}
                title="Focus on granular transactions ledger"
              >
                <FileText size={13} />
                <span>Transactions</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className="sales-action-btn export-btn"
            onClick={handleExportCSV}
            disabled={filteredSales.length === 0}
            title="Export filtered records to CSV spreadsheet"
          >
            <Download size={15} />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            className={`sales-action-btn refresh-btn ${refreshing ? "spinning" : ""}`}
            onClick={() => void loadSales(true)}
            title="Reload live ledger"
            aria-label="Refresh sales records"
          >
            <RefreshCw size={15} />
          </button>

          {canRecordSale && (
            <button
              type="button"
              className="sales-action-btn primary-new-sale-btn"
              onClick={() => setNewSaleOpen(true)}
            >
              <Plus size={16} />
              <span>Record New Sale</span>
            </button>
          )}
        </div>
      </div>

      {newSaleSuccess && (
        <div className="sales-success-banner" role="status">
          <CheckCircle2 size={16} />
          <span>{newSaleSuccess}</span>
          <button type="button" onClick={() => setNewSaleSuccess("")} className="banner-close-btn">
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="sales-error-banner" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button type="button" onClick={() => void loadSales(true)} className="banner-retry-btn">
            Retry
          </button>
        </div>
      )}

      {/* ── 2. Strategic Sales KPI Health Deck (6 Strategic Metrics) ── */}
      {/* ── 2. EXECUTIVE KPI SCORECARD GRID (Hidden for BA roles) ── */}
      {!isBA && (
      <div className="sales-tracker-kpi-grid">
        {/* KPI 1: Gross Revenue */}
        <div className="tracker-kpi-card card-revenue">
          <div className="kpi-top">
            <span className="kpi-label">Gross Revenue Turnover</span>
            <div className="kpi-icon-pill icon-revenue">
              <DollarSign size={16} />
            </div>
          </div>
          <strong className="kpi-value">{formatCurrency(totalGrossRevenue)}</strong>
          <div className="kpi-footer">
            <span className="kpi-sub-text">{filteredSales.length} Total Transactions</span>
            <span className="kpi-chip chip-success">Avg {formatCurrency(averageOrderValue)}</span>
          </div>
        </div>

        {/* KPI 2: Volume Flow & Units Breakdown */}
        <div className="tracker-kpi-card card-volume">
          <div className="kpi-top">
            <span className="kpi-label">Volume Distributed</span>
            <div className="kpi-icon-pill icon-volume">
              <Package size={16} />
            </div>
          </div>
          <strong className="kpi-value">{totalUnitsDistributed.toLocaleString()} Units</strong>
          <div className="kpi-footer">
            <span className="kpi-sub-text">
              {casesCount.toLocaleString()} Cases · {bottlesCount.toLocaleString()} Bottles
            </span>
            <span className="kpi-chip chip-info">{averageUnitsPerOrder} / Order</span>
          </div>
        </div>

        {/* KPI 3: Cash Realized */}
        <div className="tracker-kpi-card card-cash">
          <div className="kpi-top">
            <span className="kpi-label">Liquid Cash Collected</span>
            <div className="kpi-icon-pill icon-cash">
              <CreditCard size={16} />
            </div>
          </div>
          <strong className="kpi-value">{formatCurrency(totalCashRealized)}</strong>
          <div className="kpi-footer">
            <div className="kpi-progress-wrap">
              <div className="kpi-progress-bar" style={{ width: `${overallCollectionRate}%` }} />
            </div>
            <span className="kpi-chip chip-success">{overallCollectionRate}% Efficiency</span>
          </div>
        </div>

        {/* KPI 4: Trade Receivables */}
        <div className="tracker-kpi-card card-credit">
          <div className="kpi-top">
            <span className="kpi-label">Trade Credit Receivables</span>
            <div className="kpi-icon-pill icon-credit">
              <AlertCircle size={16} />
            </div>
          </div>
          <strong className="kpi-value">{formatCurrency(totalTradeReceivables)}</strong>
          <div className="kpi-footer">
            <span className="kpi-sub-text">
              {pendingCreditStoresCount} Pending {pendingCreditStoresCount === 1 ? "Store" : "Stores"}
            </span>
            <span className={`kpi-chip ${totalTradeReceivables > 0 ? "chip-warning" : "chip-success"}`}>
              {totalTradeReceivables > 0 ? "Credit Exposure" : "Zero Debt"}
            </span>
          </div>
        </div>

        {/* KPI 5: Active Retail Network */}
        <div className="tracker-kpi-card card-outlets">
          <div className="kpi-top">
            <span className="kpi-label">Active Buying Outlets</span>
            <div className="kpi-icon-pill icon-outlets">
              <Store size={16} />
            </div>
          </div>
          <strong className="kpi-value">{uniqueActiveOutlets} Stores</strong>
          <div className="kpi-footer">
            <span className="kpi-sub-text">Across registered trade routes</span>
            <span className="kpi-chip chip-brand">
              {uniqueActiveOutlets > 0 && filteredSales.length > 0
                ? `${(filteredSales.length / uniqueActiveOutlets).toFixed(1)} Orders/Store`
                : "0.0 Orders/Store"}
            </span>
          </div>
        </div>

        {/* KPI 6: Sales Velocity & Rep Attainment */}
        <div className="tracker-kpi-card card-velocity">
          <div className="kpi-top">
            <span className="kpi-label">Commercial Velocity</span>
            <div className="kpi-icon-pill icon-velocity">
              <Flame size={16} />
            </div>
          </div>
          <strong className="kpi-value">
            {totalActiveDaysCount > 0
              ? `${formatCompactCurrency(Math.round(totalGrossRevenue / totalActiveDaysCount))} / Day`
              : "₦0 / Day"}
          </strong>
          <div className="kpi-footer">
            <span className="kpi-sub-text">
              {uniqueActiveRepsCount} Active Field {uniqueActiveRepsCount === 1 ? "Agent" : "Agents"}
            </span>
            <span className="kpi-chip chip-success">Top Run-Rate</span>
          </div>
        </div>
      </div>
      )}

      {/* ── 3. VISUAL CHARTS & ANALYTICS SUITE (Rendered in 'complete' and 'tracker' views) ── */}
      {!isBA && viewMode !== "ledger" && (
        <div className="sales-charts-suite">
          {/* Top Charts Row: Timeline Velocity + Payment Donut */}
          <div className="charts-main-grid">
            {/* Chart 1: Sales Velocity & Revenue Timeline (Interactive SVG) */}
            <div className="sales-chart-card timeline-chart-card">
              <div className="chart-card-header">
                <div className="chart-title-wrap">
                  <div className="chart-icon-box">
                    <TrendingUp size={16} />
                  </div>
                  <div>
                    <h3 className="chart-title">Commercial Velocity & Run-Rate Timeline</h3>
                    <span className="chart-subtitle">
                      Daily temporal distribution of revenue and volume flow across posting periods
                    </span>
                  </div>
                </div>

                <div className="chart-controls-group">
                  <div className="chart-metric-toggle">
                    <button
                      type="button"
                      className={`metric-toggle-btn ${chartMetric === "revenue" ? "active" : ""}`}
                      onClick={() => setChartMetric("revenue")}
                    >
                      Revenue (₦)
                    </button>
                    <button
                      type="button"
                      className={`metric-toggle-btn ${chartMetric === "units" ? "active" : ""}`}
                      onClick={() => setChartMetric("units")}
                    >
                      Units
                    </button>
                  </div>
                </div>
              </div>

              <div className="chart-card-body">
                {timelineData.length === 0 ? (
                  <div className="chart-empty-state">
                    <Activity size={32} />
                    <p>No sales activity recorded in the selected period.</p>
                  </div>
                ) : (
                  <div className="timeline-svg-container">
                    <svg viewBox="0 0 760 220" className="timeline-svg" preserveAspectRatio="none">
                      <defs>
                        <linearGradient id="salesBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#075544" stopOpacity="0.95" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0.65" />
                        </linearGradient>
                        <linearGradient id="salesAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity="0.25" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>

                      {/* Horizontal Grid lines */}
                      <line x1="40" y1="20" x2="740" y2="20" stroke="#f1f5f9" strokeDasharray="3 3" />
                      <line x1="40" y1="70" x2="740" y2="70" stroke="#f1f5f9" strokeDasharray="3 3" />
                      <line x1="40" y1="120" x2="740" y2="120" stroke="#f1f5f9" strokeDasharray="3 3" />
                      <line x1="40" y1="170" x2="740" y2="170" stroke="#e2e8f0" />

                      {/* Y-Axis Labels */}
                      <text x="35" y="24" textAnchor="end" className="chart-axis-label">
                        {chartMetric === "revenue"
                          ? formatCompactCurrency(maxTimelineMetric)
                          : maxTimelineMetric}
                      </text>
                      <text x="35" y="99" textAnchor="end" className="chart-axis-label">
                        {chartMetric === "revenue"
                          ? formatCompactCurrency(maxTimelineMetric / 2)
                          : Math.round(maxTimelineMetric / 2)}
                      </text>
                      <text x="35" y="174" textAnchor="end" className="chart-axis-label">
                        0
                      </text>

                      {/* Timeline Bars */}
                      {timelineData.map((d, i) => {
                        const count = timelineData.length;
                        const slotWidth = (700 - 40) / Math.max(1, count);
                        const x = 50 + i * slotWidth;
                        const barWidth = Math.max(14, slotWidth * 0.55);
                        const val = chartMetric === "revenue" ? d.revenue : d.units;
                        const height = Math.max(6, (val / maxTimelineMetric) * 145);
                        const y = 170 - height;
                        const isHovered = hoveredTimelineBar === i;

                        return (
                          <g
                            key={d.date}
                            className="timeline-bar-group"
                            onMouseEnter={() => setHoveredTimelineBar(i)}
                            onMouseLeave={() => setHoveredTimelineBar(null)}
                          >
                            <rect
                              x={x}
                              y={y}
                              width={barWidth}
                              height={height}
                              rx="4"
                              ry="4"
                              fill="url(#salesBarGrad)"
                              className={`svg-bar-rect ${isHovered ? "bar-hovered" : ""}`}
                            />
                            {/* X-axis date text */}
                            <text
                              x={x + barWidth / 2}
                              y="192"
                              textAnchor="middle"
                              className="chart-axis-date"
                            >
                              {d.displayDate}
                            </text>
                          </g>
                        );
                      })}
                    </svg>

                    {/* Interactive Floating Hover Card */}
                    {hoveredTimelineBar !== null && timelineData[hoveredTimelineBar] && (
                      <div className="timeline-tooltip-card">
                        <div className="tooltip-date">
                          📅 {timelineData[hoveredTimelineBar].displayDate}
                        </div>
                        <div className="tooltip-row">
                          <span>Gross Turnover:</span>
                          <strong>{formatCurrency(timelineData[hoveredTimelineBar].revenue)}</strong>
                        </div>
                        <div className="tooltip-row">
                          <span>Volume Flow:</span>
                          <strong>{timelineData[hoveredTimelineBar].units.toLocaleString()} Units</strong>
                        </div>
                        <div className="tooltip-row">
                          <span>Transactions:</span>
                          <strong>{timelineData[hoveredTimelineBar].count} Invoices</strong>
                        </div>
                        <div className="tooltip-row">
                          <span>Cash Settled:</span>
                          <span style={{ color: "#10b981", fontWeight: 700 }}>
                            {formatCurrency(timelineData[hoveredTimelineBar].paid)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Chart 2: Payment Settlement & Liquidity Mix (Donut & Proportions) */}
            <div className="sales-chart-card payment-donut-card">
              <div className="chart-card-header">
                <div className="chart-title-wrap">
                  <div className="chart-icon-box">
                    <PieChart size={16} />
                  </div>
                  <div>
                    <h3 className="chart-title">Payment Settlement Mix</h3>
                    <span className="chart-subtitle">Settlement liquidity vs trade receivables</span>
                  </div>
                </div>
              </div>

              <div className="chart-card-body payment-donut-body">
                <div className="donut-visual-wrap">
                  <svg viewBox="0 0 160 160" className="donut-svg">
                    <circle
                      cx="80"
                      cy="80"
                      r="60"
                      fill="none"
                      stroke="#f1f5f9"
                      strokeWidth="18"
                    />
                    {(() => {
                      const total = totalGrossRevenue || 1;
                      let accumulatedPct = 0;
                      const circumference = 2 * Math.PI * 60; // 376.99

                      return paymentSettlementMix.map((seg) => {
                        const pct = Math.max(0, seg.amount / total);
                        const strokeLength = pct * circumference;
                        const strokeOffset = -(accumulatedPct * circumference);
                        accumulatedPct += pct;

                        return (
                          <circle
                            key={seg.label}
                            cx="80"
                            cy="80"
                            r="60"
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="18"
                            strokeDasharray={`${strokeLength} ${circumference - strokeLength}`}
                            strokeDashoffset={strokeOffset}
                            transform="rotate(-90 80 80)"
                            style={{ transition: "all 0.6s ease" }}
                          />
                        );
                      });
                    })()}
                  </svg>
                  <div className="donut-center-info">
                    <strong className="donut-center-value">{overallCollectionRate}%</strong>
                    <span className="donut-center-sub">Collected</span>
                  </div>
                </div>

                <div className="donut-legend-list">
                  {paymentSettlementMix.map((item) => (
                    <div className="donut-legend-item" key={item.label}>
                      <div className="legend-item-left">
                        <span className="legend-dot" style={{ background: item.color }} />
                        <span className="legend-label">{item.label}</span>
                      </div>
                      <div className="legend-item-right">
                        <strong className="legend-amount">{formatCurrency(item.amount)}</strong>
                        <span className="legend-pct">({item.pct}%)</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Analytics Grid (3 Columns: Product Matrix, Territory Distribution, Rep Leaderboard) */}
          <div className="charts-secondary-grid">
            {/* Chart 3: Top Beverage Brand Contribution Matrix */}
            <div className="sales-chart-card product-matrix-card">
              <div className="chart-card-header">
                <div className="chart-title-wrap">
                  <div className="chart-icon-box">
                    <Package size={16} />
                  </div>
                  <div>
                    <h3 className="chart-title">Beverage Brand Contribution</h3>
                    <span className="chart-subtitle">Ranked volume velocity & revenue turnover</span>
                  </div>
                </div>
              </div>

              <div className="chart-card-body">
                {productContribution.length === 0 ? (
                  <div className="chart-empty-state">
                    <Package size={28} />
                    <p>No beverage sales data available.</p>
                  </div>
                ) : (
                  <div className="product-rank-list">
                    {productContribution.slice(0, 5).map((prod) => (
                      <div className="product-rank-item" key={prod.name}>
                        <div className="prod-rank-header">
                          <div className="prod-rank-title">
                            <span className="rank-num">#{prod.rank}</span>
                            <strong>{prod.name}</strong>
                          </div>
                          <div className="prod-rank-values">
                            <strong>{formatCurrency(prod.revenue)}</strong>
                            <span className="prod-share-badge">{prod.sharePct}% Share</span>
                          </div>
                        </div>

                        <div className="prod-progress-track">
                          <div
                            className="prod-progress-fill"
                            style={{
                              width: `${Math.max(8, prod.sharePct)}%`,
                              background:
                                prod.rank === 1
                                  ? "#075544"
                                  : prod.rank === 2
                                  ? "#0284c7"
                                  : prod.rank === 3
                                  ? "#10b981"
                                  : "#64748b",
                            }}
                          />
                        </div>

                        <div className="prod-meta-footer">
                          <span>{prod.units.toLocaleString()} Total Units</span>
                          <span>
                            {prod.cases > 0 && `${prod.cases} Cases`}
                            {prod.cases > 0 && prod.bottles > 0 && " · "}
                            {prod.bottles > 0 && `${prod.bottles} Bottles`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Chart 4: Regional Territory Sales Distribution */}
            <div className="sales-chart-card territory-matrix-card">
              <div className="chart-card-header">
                <div className="chart-title-wrap">
                  <div className="chart-icon-box">
                    <MapPin size={16} />
                  </div>
                  <div>
                    <h3 className="chart-title">Regional Footprint & Density</h3>
                    <span className="chart-subtitle">Territory revenue distribution & outlet depth</span>
                  </div>
                </div>
              </div>

              <div className="chart-card-body">
                {regionalDistribution.length === 0 ? (
                  <div className="chart-empty-state">
                    <MapPin size={28} />
                    <p>No regional transaction data available.</p>
                  </div>
                ) : (
                  <div className="territory-rank-list">
                    {regionalDistribution.slice(0, 5).map((reg, idx) => (
                      <div className="territory-rank-item" key={reg.region}>
                        <div className="territory-item-top">
                          <div className="territory-name-wrap">
                            <span className="territory-dot" />
                            <strong>{reg.region}</strong>
                          </div>
                          <div className="territory-amount-wrap">
                            <strong>{formatCurrency(reg.revenue)}</strong>
                            <span className="territory-share">{reg.sharePct}%</span>
                          </div>
                        </div>

                        <div className="territory-bar-track">
                          <div
                            className="territory-bar-fill"
                            style={{
                              width: `${Math.max(10, reg.sharePct)}%`,
                              background: idx === 0 ? "#075544" : "#0d9488",
                            }}
                          />
                        </div>

                        <div className="territory-item-footer">
                          <span>📍 {reg.outletsCount} Purchasing Stores</span>
                          <span>📦 {reg.units.toLocaleString()} Units</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Chart 5: Top Sales Reps Leaderboard */}
            <div className="sales-chart-card rep-leaderboard-card">
              <div className="chart-card-header">
                <div className="chart-title-wrap">
                  <div className="chart-icon-box">
                    <Trophy size={16} />
                  </div>
                  <div>
                    <h3 className="chart-title">Top Sales Rep Leaderboard</h3>
                    <span className="chart-subtitle">Field execution velocity & collection rate</span>
                  </div>
                </div>
              </div>

              <div className="chart-card-body">
                {repLeaderboard.length === 0 ? (
                  <div className="chart-empty-state">
                    <Users size={28} />
                    <p>No sales rep performance records found.</p>
                  </div>
                ) : (
                  <div className="rep-leaderboard-list">
                    {repLeaderboard.map((rep) => (
                      <div className="rep-leader-item" key={rep.name}>
                        <div className="rep-rank-medal">
                          {rep.rank === 1 ? "🥇" : rep.rank === 2 ? "🥈" : rep.rank === 3 ? "🥉" : `#${rep.rank}`}
                        </div>

                        <div className="rep-info-col">
                          <strong className="rep-name">{rep.name}</strong>
                          <span className="rep-role-tag">{rep.role} · {rep.count} Deals</span>
                        </div>

                        <div className="rep-figures-col">
                          <strong className="rep-rev-val">{formatCurrency(rep.revenue)}</strong>
                          <span
                            className={`rep-collect-chip ${
                              rep.collectionRate >= 90
                                ? "chip-green"
                                : rep.collectionRate >= 70
                                ? "chip-blue"
                                : "chip-amber"
                            }`}
                          >
                            {rep.collectionRate}% Paid
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. MODERN SALES INTELLIGENCE & FILTER SUITE ── */}
      <div className="sales-filter-suite-pro">
        {/* Status Filter Tabs */}
        <div className="sales-status-tabs-row">
          <div className="status-tabs-group">
            <button
              type="button"
              className={`status-tab-btn ${statusTab === "all" ? "tab-active" : ""}`}
              onClick={() => setStatusTab("all")}
            >
              <span>All Transactions</span>
              <span className="tab-count">{baseFilteredSales.length}</span>
            </button>
            <button
              type="button"
              className={`status-tab-btn ${statusTab === "paid" ? "tab-active" : ""}`}
              onClick={() => setStatusTab("paid")}
            >
              <CheckCircle2 size={13} className="tab-icon paid-color" />
              <span>Paid in Full</span>
              <span className="tab-count count-paid">{paidCount}</span>
            </button>
            <button
              type="button"
              className={`status-tab-btn ${statusTab === "partial" ? "tab-active" : ""}`}
              onClick={() => setStatusTab("partial")}
            >
              <Coins size={13} className="tab-icon partial-color" />
              <span>Partially Paid</span>
              <span className="tab-count count-partial">{partialCount}</span>
            </button>
            <button
              type="button"
              className={`status-tab-btn ${statusTab === "unpaid" ? "tab-active" : ""}`}
              onClick={() => setStatusTab("unpaid")}
            >
              <AlertCircle size={13} className="tab-icon unpaid-color" />
              <span>Credit / Unpaid</span>
              <span className="tab-count count-unpaid">{unpaidCount}</span>
            </button>
          </div>

          {activeFiltersCount > 0 && (
            <button
              type="button"
              className="clear-filters-link-btn"
              onClick={handleClearFilters}
            >
              <RotateCcw size={13} />
              <span>Clear All Filters ({activeFiltersCount})</span>
            </button>
          )}
        </div>

        {/* Multi-Parameter Search & Control Grid */}
        <div className="sales-filter-controls-grid">
          {/* Search Box */}
          <div className="filter-search-box">
            <Search size={15} className="search-icon" />
            <input
              type="text"
              placeholder="Search outlet, beverage, rep, ref ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="search-input"
            />
            {search && (
              <button type="button" onClick={() => setSearch("")} className="search-clear-btn">
                <X size={13} />
              </button>
            )}
          </div>

          {/* Period Presets */}
          <SearchableSelect
            value={periodFilter}
            onChange={handlePeriodChange}
            icon={<Calendar size={14} />}
            placeholder="All Posting Periods"
            searchPlaceholder="Search period..."
            ariaLabel="Filter by posting period"
            options={[
              { value: "all", label: "All Posting Periods" },
              { value: "today", label: "Today" },
              { value: "yesterday", label: "Yesterday" },
              { value: "this_week", label: "This Week" },
              { value: "last_week", label: "Last Week" },
              { value: "this_month", label: "This Month" },
              { value: "last_month", label: "Last Month" },
              { value: "this_quarter", label: "This Quarter" },
              { value: "this_year", label: "This Year" },
            ]}
          />

          {/* Custom Date Range Picker (Start Date to End Date) */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              height: 40,
              padding: "0 10px",
              borderRadius: 10,
              border: startDate || endDate ? "1px solid #075544" : "1px solid #e2e8f0",
              background: startDate || endDate ? "#f0fdf9" : "#ffffff",
              boxSizing: "border-box",
              minWidth: 250,
            }}
            title="Filter sales by custom start and end date"
          >
            <Calendar size={14} style={{ color: "#64748b", flexShrink: 0 }} />
            <input
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(e) => {
                setPeriodFilter("all");
                setStartDate(e.target.value);
              }}
              aria-label="Sale start date"
              style={{
                border: "none",
                background: "transparent",
                fontSize: 12.5,
                fontWeight: 600,
                color: "#0f172a",
                outline: "none",
                flex: 1,
                minWidth: 105,
              }}
            />
            <span style={{ fontSize: 11.5, color: "#64748b", flexShrink: 0 }}>to</span>
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => {
                setPeriodFilter("all");
                setEndDate(e.target.value);
              }}
              aria-label="Sale end date"
              style={{
                border: "none",
                background: "transparent",
                fontSize: 12.5,
                fontWeight: 600,
                color: "#0f172a",
                outline: "none",
                flex: 1,
                minWidth: 105,
              }}
            />
          </div>

          {/* Outlet Selector */}
          <SearchableSelect
            value={outletFilter}
            onChange={setOutletFilter}
            icon={<Store size={14} />}
            placeholder="All Retail Outlets"
            searchPlaceholder="Search outlets..."
            ariaLabel="Filter by retail outlet"
            options={[
              { value: "all", label: "All Retail Outlets" },
              ...outletsOptions.map((o) => ({
                value: o.id,
                label: o.name,
              })),
            ]}
          />

          {/* Sales Rep Selector */}
          <SearchableSelect
            value={repFilter}
            onChange={setRepFilter}
            icon={<User size={14} />}
            placeholder="All Sales Reps"
            searchPlaceholder="Search rep or role..."
            ariaLabel="Filter by sales representative"
            options={[
              { value: "all", label: "All Sales Reps" },
              ...repsOptions.map((r) => ({
                value: r.id,
                label: r.name,
                sublabel: r.role_name || undefined,
                keywords: r.role_name || undefined,
              })),
            ]}
          />

          {/* Territory / Region Selector */}
          <SearchableSelect
            value={regionFilter}
            onChange={setRegionFilter}
            icon={<MapPin size={14} />}
            placeholder="All Regions / States"
            searchPlaceholder="Search region or state..."
            ariaLabel="Filter by region or state"
            options={[
              { value: "all", label: "All Regions / States" },
              ...regionOptions.map((r) => ({
                value: r,
                label: r,
              })),
            ]}
          />
        </div>

        {/* Active Filter Chips */}
        {activeFiltersCount > 0 && (
          <div className="active-filter-chips-bar">
            <span className="chips-label">Active Filters:</span>
            {statusTab !== "all" && (
              <span className="filter-chip">
                Status: {statusTab}
                <button type="button" onClick={() => setStatusTab("all")}>×</button>
              </span>
            )}
            {periodFilter !== "all" && (
              <span className="filter-chip">
                Period: {periodFilter.replace("_", " ")}
                <button type="button" onClick={() => handlePeriodChange("all")}>×</button>
              </span>
            )}
            {periodFilter === "all" && (startDate || endDate) && (
              <span className="filter-chip">
                Date: {startDate || "Start"} to {endDate || "Today"}
                <button
                  type="button"
                  onClick={() => {
                    setStartDate("");
                    setEndDate("");
                  }}
                >
                  ×
                </button>
              </span>
            )}
            {outletFilter !== "all" && (
              <span className="filter-chip">
                Outlet: {outletsOptions.find((o) => o.id === outletFilter)?.name || outletFilter}
                <button type="button" onClick={() => setOutletFilter("all")}>×</button>
              </span>
            )}
            {repFilter !== "all" && (
              <span className="filter-chip">
                Rep: {repsOptions.find((r) => r.id === repFilter)?.name || repFilter}
                <button type="button" onClick={() => setRepFilter("all")}>×</button>
              </span>
            )}
            {regionFilter !== "all" && (
              <span className="filter-chip">
                Region: {regionFilter}
                <button type="button" onClick={() => setRegionFilter("all")}>×</button>
              </span>
            )}
            {search && (
              <span className="filter-chip">
                Query: "{search}"
                <button type="button" onClick={() => setSearch("")}>×</button>
              </span>
            )}
          </div>
        )}
      </div>

      {/* ── 4B. COMPACT FILTERED TOTALS STRIP (BA roles only) ── */}
      {isBA && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 10,
            marginBottom: 14,
          }}
        >
          {[
            { label: "Filtered Sales", value: formatCurrency(totalGrossRevenue), sub: `${groupedTransactions.length} invoice${groupedTransactions.length === 1 ? "" : "s"}`, color: "#064e3b" },
            { label: "Volume Sold", value: `${totalUnitsDistributed.toLocaleString()} units`, sub: `${casesCount.toLocaleString()} cs · ${bottlesCount.toLocaleString()} btl`, color: "#1d4ed8" },
            { label: "Total Paid", value: formatCurrency(totalCashRealized), sub: `${overallCollectionRate}% collected`, color: "#047857" },
            { label: "Balance Due", value: formatCurrency(totalTradeReceivables), sub: totalTradeReceivables > 0 ? `${pendingCreditStoresCount} pending store${pendingCreditStoresCount === 1 ? "" : "s"}` : "All settled", color: totalTradeReceivables > 0 ? "#b45309" : "#64748b" },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderLeft: `3px solid ${item.color}`,
                borderRadius: 10,
                padding: "10px 14px",
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                {item.label}
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#0f172a", marginTop: 3 }}>
                {item.value}
              </div>
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                {item.sub}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── 5. HIGH-DENSITY EXECUTIVE SALES LEDGER TABLE (Rendered in 'complete' and 'ledger' views) ── */}
      {viewMode !== "tracker" && (
        <div className="sales-table-card">
          <div className="table-header-indicator-bar">
            <div className="indicator-left">
              <FileText size={15} />
              <strong className="indicator-title">Itemized Commercial Transactions Ledger</strong>
              <span className="indicator-count">
                ({groupedTransactions.length} Invoices · {filteredSales.length} Line Items)
              </span>
            </div>
            <span className="indicator-sum">
              Total Filtered Volume: <strong>{totalUnitsDistributed.toLocaleString()} Units</strong> ({formatCurrency(totalGrossRevenue)})
            </span>
          </div>

          {visibleLoading ? (
            <div style={{ padding: 24 }}>
              <TableSkeleton rows={8} cols={7} />
            </div>
          ) : activeFiltersCount === 0 ? (
            <div className="sales-empty-state">
              <Filter size={40} />
              <h4>Select a filter to view sales transactions</h4>
              <p>
                Choose a Date Range, Posting Period, Retail Outlet, Sales Rep, Region, Payment Status tab, or enter a search query above to load matching sales records.
              </p>
              {groupedTransactions.length > 0 && (
                <span
                  style={{
                    display: "inline-block",
                    marginTop: 6,
                    padding: "4px 11px",
                    borderRadius: 999,
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    background: "#ecfdf5",
                    color: "#065f46",
                    border: "1px solid #a7f3d0",
                  }}
                >
                  {groupedTransactions.length.toLocaleString()} invoice{groupedTransactions.length === 1 ? "" : "s"} ({filteredSales.length.toLocaleString()} line items) available
                </span>
              )}
            </div>
          ) : filteredSales.length === 0 ? (
            <div className="sales-empty-state">
              <ShoppingCart size={40} />
              <h4>No sales transactions matched your criteria</h4>
              <p>Try adjusting your search terms, changing the date range, or record a new transaction.</p>
              {canRecordSale && (
                <button
                  type="button"
                  className="sales-action-btn primary-new-sale-btn"
                  onClick={() => setNewSaleOpen(true)}
                  style={{ marginTop: 8 }}
                >
                  <Plus size={15} />
                  <span>Record New Sale</span>
                </button>
              )}
            </div>
          ) : (
            <div className="table-responsive-container">
              <table className="sales-ledger-table">
                <thead>
                  <tr>
                    <th>Ref / TXN ID</th>
                    <th>Sale Date</th>
                    <th>Retail Outlet</th>
                    <th>Beverage Item</th>
                    <th>Sales Rep</th>
                    <th style={{ textAlign: "right" }}>Total Amount</th>
                    <th style={{ textAlign: "right" }}>Settlement</th>
                    <th>Payment Status</th>
                    <th style={{ textAlign: "center", width: 245 }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTransactions.map((group) => {
                    const sale = group.primary;
                    const isMulti = group.items.length > 1;
                    const isExpanded = expandedTxnKey === group.groupKey;
                    const total = group.totalAmount;
                    const paid = group.amountPaid;
                    const bal = group.balance;
                    const isPaid = paid >= total || bal <= 0;
                    const isPartial = paid > 0 && bal > 0;
                    const refCode = group.groupKey || sale.reference || sale.id.slice(0, 8).toUpperCase();
                    const sentInfo =
                      sentInvoicesMap[group.groupKey] ||
                      sentInvoicesMap[sale.reference || sale.id];

                    return (
                      <Fragment key={group.groupKey}>
                        <tr className="ledger-table-row">
                          {/* Ref ID */}
                          <td>
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                              <button
                                type="button"
                                className="ref-code-pill"
                                onClick={() => handleCopyReference(refCode)}
                                title="Click to copy Transaction / Reference ID"
                              >
                                <span>{refCode}</span>
                                {copiedRef === refCode ? <Check size={11} /> : <Copy size={11} />}
                              </button>
                              {isMulti && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedTxnKey((prev) =>
                                      prev === group.groupKey ? null : group.groupKey
                                    )
                                  }
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    padding: "2px 7px",
                                    borderRadius: 999,
                                    border: "1px solid #a7f3d0",
                                    background: isExpanded ? "#075544" : "#ecfdf5",
                                    color: isExpanded ? "#ffffff" : "#065f46",
                                    cursor: "pointer",
                                  }}
                                  title="Toggle individual line-item actions"
                                >
                                  {group.items.length} Items {isExpanded ? "▲" : "▼"}
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Date */}
                          <td>
                            <span className="cell-date-text">{formatDate(sale.sale_date || sale.created_at || null)}</span>
                          </td>

                          {/* Outlet */}
                          <td>
                            <div className="cell-outlet-wrap">
                              <Store size={14} className="cell-store-icon" />
                              <div>
                                <strong className="cell-store-name">{sale.outlet || "Direct Retail Store"}</strong>
                                {sale.outlet_region && (
                                  <span className="cell-store-region">{sale.outlet_region}</span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Product & Volume (all line items in this order) */}
                          <td>
                            <div className="cell-product-wrap" style={{ gap: isMulti ? 4 : undefined }}>
                              {group.items.map((item) => (
                                <div
                                  key={item.id}
                                  style={{
                                    display: "flex",
                                    alignItems: "baseline",
                                    justifyContent: "space-between",
                                    gap: 8,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <strong className="cell-drink-name">
                                    {item.drink_type || "Beverage Product"}
                                  </strong>
                                  <span className="cell-unit-tag">
                                    {Number(item.quantity ?? 0).toLocaleString()} {getUnitLabel(item.unit_type)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>

                          {/* Sales Rep */}
                          <td>
                            <div className="cell-rep-wrap">
                              <div className="cell-rep-avatar">
                                {sale.staff ? sale.staff.slice(0, 2).toUpperCase() : "SR"}
                              </div>
                              <div>
                                <span className="cell-rep-name">{sale.staff || "Sales Rep"}</span>
                                {sale.staff_role && (
                                  <span className="cell-rep-role">{formatRoleName(sale.staff_role)}</span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Total Amount */}
                          <td style={{ textAlign: "right" }}>
                            <strong className="cell-total-amount">{formatCurrency(total)}</strong>
                          </td>

                          {/* Settlement */}
                          <td style={{ textAlign: "right" }}>
                            <div className="cell-settle-wrap">
                              <span className="cell-paid-amount">Paid: {formatCurrency(paid)}</span>
                              {bal > 0 ? (
                                <span className="cell-bal-due">Due: {formatCurrency(bal)}</span>
                              ) : (
                                <span className="cell-bal-zero">₦0 Due</span>
                              )}
                            </div>
                          </td>

                          {/* Payment Status Badge */}
                          <td>
                            <span
                              className={`ledger-status-chip ${
                                isPaid
                                  ? "status-chip-paid"
                                  : isPartial
                                  ? "status-chip-partial"
                                  : "status-chip-credit"
                              }`}
                            >
                              {isPaid ? "Paid" : isPartial ? "Partial" : "Credit"}
                            </span>
                          </td>

                          {/* Action Buttons */}
                          <td style={{ textAlign: "center" }}>
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                justifyContent: "center",
                              }}
                            >
                              <button
                                type="button"
                                className="table-view-btn"
                                onClick={() => setSelectedSaleDetail(sale)}
                                title={
                                  isMulti
                                    ? `View unified receipt (${group.items.length} items)`
                                    : "View detailed receipt slip"
                                }
                              >
                                <FileText size={13} />
                                <span>Receipt</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setEmailingSale(sale)}
                                style={{
                                  background: sentInfo ? "#ecfdf5" : "#f0fdf4",
                                  border: sentInfo
                                    ? "1px solid #6ee7b7"
                                    : "1px solid #bbf7d0",
                                  color: "#065f46",
                                  cursor: "pointer",
                                  padding: "5px 9px",
                                  borderRadius: 6,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  whiteSpace: "nowrap",
                                }}
                                title={
                                  sentInfo
                                    ? `Last emailed to ${sentInfo.to} — click to email invoice again`
                                    : "Email sales invoice to customer"
                                }
                              >
                                {sentInfo ? <Check size={12} color="#059669" /> : <Mail size={12} />}
                                <span>{sentInfo ? "Emailed" : "Email"}</span>
                              </button>

                              {canUserEditSale(sale) && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditSale(sale)}
                                  style={{
                                    background: "#eff6ff",
                                    border: "1px solid #bfdbfe",
                                    color: "#1d4ed8",
                                    cursor: "pointer",
                                    padding: "4px 8px",
                                    borderRadius: 6,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3,
                                    fontSize: 11,
                                    fontWeight: 600,
                                  }}
                                  title={
                                    isMulti
                                      ? `Edit all ${group.items.length} items in this sale together`
                                      : isAdmin && !isOwnSaleRecord(sale)
                                      ? `Edit ${sale.staff || "staff"}'s sale record (Admin)`
                                      : "Update your sales record (Reason required)"
                                  }
                                >
                                  <Pencil size={11} />
                                  <span>Edit</span>
                                </button>
                              )}

                              {!isMulti && isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSale(sale)}
                                  style={{
                                    background: "#fef2f2",
                                    border: "1px solid #fecaca",
                                    color: "#dc2626",
                                    cursor: "pointer",
                                    padding: "4px 6px",
                                    borderRadius: 6,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3,
                                    fontSize: 11,
                                    fontWeight: 600,
                                  }}
                                  title="Delete sale (Admin only)"
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* Expanded per-item Edit/Delete drawer for multi-item orders */}
                        {isMulti && isExpanded && (
                          <tr>
                            <td
                              colSpan={9}
                              style={{
                                background: "#f8fafc",
                                padding: "10px 18px",
                                borderBottom: "1px solid #e2e8f0",
                              }}
                            >
                              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#064e3b" }}>
                                  Line Items in Invoice {refCode} ({group.items.length} items)
                                </div>
                                {group.items.map((item, idx) => (
                                  <div
                                    key={item.id}
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      flexWrap: "wrap",
                                      gap: 10,
                                      padding: "7px 12px",
                                      background: "#ffffff",
                                      border: "1px solid #e2e8f0",
                                      borderRadius: 8,
                                      fontSize: 12.5,
                                    }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                      <span style={{ color: "#94a3b8", fontWeight: 700 }}>#{idx + 1}</span>
                                      <strong>{item.drink_type || "Beverage Product"}</strong>
                                      <span className="cell-unit-tag">
                                        {Number(item.quantity ?? 0).toLocaleString()} {getUnitLabel(item.unit_type)}
                                      </span>
                                    </div>
                                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                      <strong>{formatCurrency(Number(item.total_amount ?? 0))}</strong>
                                      <span style={{ fontSize: 11.5, color: "#059669" }}>
                                        Paid: {formatCurrency(Number(item.amount_paid ?? 0))}
                                      </span>
                                      {canUserEditSale(item) && (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenEditSale(item)}
                                          style={{
                                            background: "#eff6ff",
                                            border: "1px solid #bfdbfe",
                                            color: "#1d4ed8",
                                            cursor: "pointer",
                                            padding: "3px 8px",
                                            borderRadius: 6,
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 3,
                                            fontSize: 11,
                                            fontWeight: 600,
                                          }}
                                        >
                                          <Pencil size={11} />
                                          <span>Edit</span>
                                        </button>
                                      )}
                                      {isAdmin && (
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteSale(item)}
                                          style={{
                                            background: "#fef2f2",
                                            border: "1px solid #fecaca",
                                            color: "#dc2626",
                                            cursor: "pointer",
                                            padding: "3px 6px",
                                            borderRadius: 6,
                                            display: "inline-flex",
                                            alignItems: "center",
                                            fontSize: 11,
                                          }}
                                          title="Delete line item (Admin only)"
                                        >
                                          <Trash2 size={11} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Table Footer & Smart Pagination Controls */}
          {activeFiltersCount > 0 && filteredSales.length > 0 && (
            <div className="sales-table-footer">
            <div className="footer-left-info">
              <span className="showing-records-text">
                Showing <strong>{startRecord}</strong> to <strong>{endRecord}</strong> of{" "}
                <strong>{totalSalesCount}</strong> transactions
              </span>
              <span className="footer-aggregate-badge">
                Filtered Sum: <strong>{formatCurrency(totalGrossRevenue)}</strong> ({totalUnitsDistributed.toLocaleString()} Units)
              </span>
            </div>

            <div className="footer-right-controls">
              {/* Page Size Picker */}
              <div className="page-size-selector">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="page-size-select"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>

              {/* Pagination Buttons */}
              <div className="pagination-btn-group">
                <button
                  type="button"
                  className="pagination-arrow-btn"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safeCurrentPage <= 1}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={16} />
                </button>

                <span className="pagination-page-indicator">
                  Page <strong>{safeCurrentPage}</strong> of <strong>{totalPages}</strong>
                </span>

                <button
                  type="button"
                  className="pagination-arrow-btn"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safeCurrentPage >= totalPages}
                  aria-label="Next page"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ── 6. TRANSACTION INVOICE / RECEIPT MODAL DRAWER ── */}
      {selectedSaleDetail && (
        <PenEdgeInvoiceModal
          key={selectedSaleDetail.id}
          sale={selectedSaleDetail}
          allSales={sales}
          outletsList={allOutletsForInvoices.length > 0 ? allOutletsForInvoices : outletsList}
          isAdmin={isAdmin}
          canEditSale={canUserEditSale(selectedSaleDetail)}
          onClose={() => setSelectedSaleDetail(null)}
          onEditSale={(toEdit) => handleOpenEditSale(toEdit)}
          onDeleteSale={(toDelete) => void handleDeleteSale(toDelete)}
          onEmailSale={(toEmailSale) => setEmailingSale(toEmailSale)}
        />
      )}

      {/* ── 6.2. EMAIL SALES INVOICE MODAL ── */}
      {emailingSale && (
        <EmailInvoiceModal
          key={emailingSale.id}
          sale={emailingSale}
          allSales={sales}
          outletsList={allOutletsForInvoices.length > 0 ? allOutletsForInvoices : outletsList}
          senderName={staff?.name}
          senderEmail={staff?.email}
          isAdmin={isAdmin}
          onClose={() => setEmailingSale(null)}
          onSent={(recipientEmail, invoiceNumber) => {
            setSentInvoicesMap(getSentInvoicesMap());
            setNewSaleSuccess(
              `Sales Invoice #${invoiceNumber} successfully emailed to ${recipientEmail}.`
            );
            setTimeout(() => setNewSaleSuccess(""), 6000);
          }}
        />
      )}

      {/* ── 6.5. EDIT SALE MODAL (OWNER WITH REASON OR ADMIN FOR ALL USERS — FIXED VIEWPORT DIALOG) ── */}
      {editingSale && canUserEditSale(editingSale) && (
        <div
          onClick={() => !isSubmittingEdit && setEditingSale(null)}
          role="presentation"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(15, 23, 42, 0.65)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px 16px",
            overflowY: "auto",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-sale-dialog-title"
            style={{
              width: "100%",
              maxWidth: 600,
              maxHeight: "92vh",
              background: "#ffffff",
              borderRadius: 18,
              border: "1px solid #e2e8f0",
              boxShadow:
                "0 24px 60px -12px rgba(15, 23, 42, 0.35), 0 0 0 1px rgba(15, 23, 42, 0.05)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              animation: "fadeIn 0.18s ease-out",
            }}
          >
            {/* Dialog Header */}
            <div
              style={{
                padding: "18px 22px",
                background: "linear-gradient(135deg, #064e3b 0%, #075544 100%)",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexShrink: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 11,
                    background: "rgba(255, 255, 255, 0.14)",
                    border: "1px solid rgba(255, 255, 255, 0.22)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <Pencil size={18} color="#ffffff" />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h3
                      id="edit-sale-dialog-title"
                      style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: "#ffffff" }}
                    >
                      {isAdmin && !isOwnSaleRecord(editingSale)
                        ? "Edit Staff Sale Transaction"
                        : "Update My Sale Transaction"}
                    </h3>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "rgba(16, 185, 129, 0.25)",
                        border: "1px solid rgba(110, 231, 183, 0.4)",
                        color: "#ecfdf5",
                        letterSpacing: "0.03em",
                      }}
                    >
                      {isAdmin && !isOwnSaleRecord(editingSale)
                        ? "ADMIN OVERRIDE"
                        : "OWN RECORD UPDATE"}
                    </span>
                  </div>
                  <p style={{ margin: "3px 0 0", fontSize: 12, color: "#a7f3d0", fontFamily: "monospace" }}>
                    Ref: {getSaleGroupKey(editingSale) || editingSale.id}
                    {editFormData.items.length > 1 ? ` • ${editFormData.items.length} Line Items` : ""}
                    {editingSale.staff ? ` • Recorded by: ${editingSale.staff}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingSale(null)}
                disabled={isSubmittingEdit}
                aria-label="Close Edit Sale dialog"
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: "rgba(255, 255, 255, 0.12)",
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                  cursor: "pointer",
                  color: "#ffffff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <X size={17} />
              </button>
            </div>

            {/* Dialog Form Body */}
            <form
              onSubmit={handleSaveEditSale}
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                minHeight: 0,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  padding: "20px 22px",
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 15,
                }}
              >
                {/* Row 1: Retail Outlet & Sale Date */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                    gap: 14,
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#334155",
                        marginBottom: 6,
                      }}
                    >
                      Retail Outlet *
                    </label>
                    <input
                      type="text"
                      list="edit-sale-outlets-datalist"
                      value={editFormData.outlet}
                      onChange={(e) =>
                        setEditFormData((prev) => ({ ...prev, outlet: e.target.value }))
                      }
                      placeholder="Enter or select retail outlet"
                      required
                      style={{
                        width: "100%",
                        height: 40,
                        padding: "0 12px",
                        borderRadius: 9,
                        border: "1px solid #cbd5e1",
                        fontSize: 13.5,
                        color: "#0f172a",
                        background: "#ffffff",
                        boxSizing: "border-box",
                      }}
                    />
                    <datalist id="edit-sale-outlets-datalist">
                      {outletsOptions.map((o) => (
                        <option key={o.id} value={o.name} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#334155",
                        marginBottom: 6,
                      }}
                    >
                      Sale Date *
                    </label>
                    <input
                      type="date"
                      value={editFormData.saleDate}
                      onChange={(e) =>
                        setEditFormData((prev) => ({ ...prev, saleDate: e.target.value }))
                      }
                      required
                      style={{
                        width: "100%",
                        height: 40,
                        padding: "0 12px",
                        borderRadius: 9,
                        border: "1px solid #cbd5e1",
                        fontSize: 13.5,
                        color: "#0f172a",
                        background: "#ffffff",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                </div>

                {/* Row 2 & 3: Beverage Line Items Basket (Single or Multi-Item Unified) */}
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <label style={{ fontSize: 12, fontWeight: 700, color: "#334155" }}>
                      Beverage Line Items ({editFormData.items.length}) *
                    </label>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "#065f46" }}>
                      Order Total: ₦{editAggregateTotal.toLocaleString()}
                    </span>
                  </div>

                  {editFormData.items.map((item, idx) => (
                    <div
                      key={item.id}
                      style={{
                        padding: "12px",
                        borderRadius: 10,
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      {editFormData.items.length > 1 && (
                        <div style={{ fontSize: 11, fontWeight: 800, color: "#075544", textTransform: "uppercase" }}>
                          Item #{idx + 1}
                        </div>
                      )}

                      <div>
                        <label
                          style={{
                            display: "block",
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#475569",
                            marginBottom: 4,
                          }}
                        >
                          Beverage Product Name *
                        </label>
                        <input
                          type="text"
                          value={item.drinkType}
                          onChange={(e) =>
                            handleUpdateEditLineItem(idx, { drinkType: e.target.value })
                          }
                          placeholder="e.g. Fercullen Single Malt"
                          required
                          style={{
                            width: "100%",
                            height: 38,
                            padding: "0 11px",
                            borderRadius: 8,
                            border: "1px solid #cbd5e1",
                            fontSize: 13,
                            color: "#0f172a",
                            background: "#ffffff",
                            boxSizing: "border-box",
                          }}
                        />
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1fr 1.2fr",
                          gap: 10,
                        }}
                      >
                        <div>
                          <label
                            style={{
                              display: "block",
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: "#475569",
                              marginBottom: 4,
                            }}
                          >
                            Quantity *
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) =>
                              handleUpdateEditLineItem(idx, {
                                quantity: Math.max(1, parseInt(e.target.value) || 1),
                              })
                            }
                            required
                            style={{
                              width: "100%",
                              height: 38,
                              padding: "0 10px",
                              borderRadius: 8,
                              border: "1px solid #cbd5e1",
                              fontSize: 13,
                              color: "#0f172a",
                              background: "#ffffff",
                              boxSizing: "border-box",
                            }}
                          />
                        </div>

                        <div>
                          <label
                            style={{
                              display: "block",
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: "#475569",
                              marginBottom: 4,
                            }}
                          >
                            Unit Type *
                          </label>
                          <select
                            value={item.unitType}
                            onChange={(e) =>
                              handleUpdateEditLineItem(idx, {
                                unitType: parseInt(e.target.value) || 1,
                              })
                            }
                            style={{
                              width: "100%",
                              height: 38,
                              padding: "0 10px",
                              borderRadius: 8,
                              border: "1px solid #cbd5e1",
                              fontSize: 13,
                              color: "#0f172a",
                              background: "#ffffff",
                              boxSizing: "border-box",
                            }}
                          >
                            <option value={1}>Bottles</option>
                            <option value={2}>Cases</option>
                          </select>
                        </div>

                        <div>
                          <label
                            style={{
                              display: "block",
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: "#475569",
                              marginBottom: 4,
                            }}
                          >
                            Line Total (₦) *
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={item.totalAmount}
                            onChange={(e) =>
                              handleUpdateEditLineItem(idx, {
                                totalAmount: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            required
                            style={{
                              width: "100%",
                              height: 38,
                              padding: "0 10px",
                              borderRadius: 8,
                              border: "1px solid #cbd5e1",
                              fontSize: 13,
                              fontWeight: 700,
                              color: "#0f172a",
                              background: "#ffffff",
                              boxSizing: "border-box",
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Row 4: Combined Order Total & Amount Paid + Quick Settlement Shortcuts */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 14,
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#334155",
                        marginBottom: 6,
                      }}
                    >
                      Combined Order Total (₦)
                    </label>
                    <div
                      style={{
                        width: "100%",
                        height: 40,
                        padding: "0 12px",
                        borderRadius: 9,
                        border: "1px solid #e2e8f0",
                        fontSize: 14,
                        fontWeight: 800,
                        color: "#064e3b",
                        background: "#f8fafc",
                        boxSizing: "border-box",
                        display: "flex",
                        alignItems: "center",
                      }}
                    >
                      ₦{editAggregateTotal.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 6,
                      }}
                    >
                      <label
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#334155",
                        }}
                      >
                        Amount Paid (₦) *
                      </label>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        <button
                          type="button"
                          onClick={() =>
                            setEditFormData((prev) => ({
                              ...prev,
                              amountPaid: editAggregateTotal,
                            }))
                          }
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 6px",
                            borderRadius: 5,
                            border: "1px solid #a7f3d0",
                            background: "#ecfdf5",
                            color: "#065f46",
                            cursor: "pointer",
                          }}
                          title="Mark entire order as Paid in Full"
                        >
                          100% Paid
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditFormData((prev) => ({
                              ...prev,
                              amountPaid: 0,
                            }))
                          }
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 6px",
                            borderRadius: 5,
                            border: "1px solid #fecaca",
                            background: "#fef2f2",
                            color: "#991b1b",
                            cursor: "pointer",
                          }}
                          title="Mark entire order as Unpaid Credit"
                        >
                          Credit (₦0)
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={editFormData.amountPaid}
                      onChange={(e) =>
                        setEditFormData((prev) => ({
                          ...prev,
                          amountPaid: Math.max(0, parseFloat(e.target.value) || 0),
                        }))
                      }
                      required
                      style={{
                        width: "100%",
                        height: 40,
                        padding: "0 12px",
                        borderRadius: 9,
                        border: "1px solid #cbd5e1",
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: "#0f172a",
                        background: "#ffffff",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                </div>

                {/* Settlement Summary Card */}
                <div
                  style={{
                    background:
                      editFormData.amountPaid >= editAggregateTotal &&
                      editAggregateTotal > 0
                        ? "#f0fdf4"
                        : editFormData.amountPaid > 0
                        ? "#fffbeb"
                        : "#fef2f2",
                    border: `1px solid ${
                      editFormData.amountPaid >= editAggregateTotal &&
                      editAggregateTotal > 0
                        ? "#bbf7d0"
                        : editFormData.amountPaid > 0
                        ? "#fde68a"
                        : "#fecaca"
                    }`,
                    padding: "12px 14px",
                    borderRadius: 10,
                    fontSize: 12.5,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                  }}
                >
                  <div>
                    <span style={{ color: "#475569", display: "block", fontSize: 11.5 }}>
                      Remaining Balance Due
                    </span>
                    <strong style={{ fontSize: 15, color: "#0f172a" }}>
                      ₦
                      {Math.max(
                        0,
                        editAggregateTotal - editFormData.amountPaid
                      ).toLocaleString()}
                    </strong>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <span style={{ color: "#475569", display: "block", fontSize: 11.5 }}>
                      Calculated Payment Status
                    </span>
                    <strong
                      style={{
                        fontSize: 12.5,
                        textTransform: "uppercase",
                        color:
                          editFormData.amountPaid >= editAggregateTotal &&
                          editAggregateTotal > 0
                            ? "#15803d"
                            : editFormData.amountPaid > 0
                            ? "#b45309"
                            : "#b91c1c",
                      }}
                    >
                      {editFormData.amountPaid >= editAggregateTotal &&
                      editAggregateTotal > 0
                        ? "✓ Paid in Full"
                        : editFormData.amountPaid > 0
                        ? "◐ Partially Paid"
                        : "● Credit (Unpaid)"}
                    </strong>
                  </div>
                </div>

                {/* Row 5: Mandatory Reason for Edit / Update (Audit Trail) */}
                <div
                  style={{
                    padding: "14px",
                    borderRadius: 12,
                    background: "#f8fafc",
                    border: `1px solid ${editReasonError ? "#f87171" : "#cbd5e1"}`,
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                    <label
                      style={{
                        fontSize: 12,
                        fontWeight: 800,
                        color: "#0f172a",
                        textTransform: "uppercase",
                        letterSpacing: "0.03em",
                      }}
                    >
                      Reason for Updating Sale Record *
                    </label>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        color: "#059669",
                        background: "#ecfdf5",
                        border: "1px solid #a7f3d0",
                        padding: "2px 8px",
                        borderRadius: 999,
                      }}
                    >
                      Required for Audit Trail
                    </span>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                      gap: 10,
                    }}
                  >
                    <div>
                      <span style={{ display: "block", fontSize: 11, fontWeight: 600, color: "#475569", marginBottom: 4 }}>
                        Amendment Category
                      </span>
                      <select
                        value={editFormData.editReasonCategory}
                        onChange={(e) =>
                          setEditFormData((prev) => ({
                            ...prev,
                            editReasonCategory: e.target.value,
                          }))
                        }
                        style={{
                          width: "100%",
                          height: 38,
                          padding: "0 10px",
                          borderRadius: 8,
                          border: "1px solid #cbd5e1",
                          fontSize: 13,
                          color: "#0f172a",
                          background: "#ffffff",
                          boxSizing: "border-box",
                        }}
                      >
                        <option value="Payment Settlement Update">Payment Settlement / Balance Collected</option>
                        <option value="Quantity Correction">Quantity / Unit Count Correction</option>
                        <option value="Price Tier Adjustment">Price Tier / Amount Adjustment</option>
                        <option value="Wrong Outlet Selected">Outlet / Customer Correction</option>
                        <option value="Product Selection Fix">Beverage Product Correction</option>
                        <option value="Sale Date Correction">Sale Date Correction</option>
                        <option value="Other Correction">Other Amendment</option>
                      </select>
                    </div>

                    <div>
                      <span style={{ display: "block", fontSize: 11, fontWeight: 600, color: "#475569", marginBottom: 4 }}>
                        Detailed Explanation *
                      </span>
                      <input
                        type="text"
                        value={editFormData.editReasonText}
                        onChange={(e) => {
                          setEditFormData((prev) => ({
                            ...prev,
                            editReasonText: e.target.value,
                          }));
                          if (editReasonError) setEditReasonError("");
                        }}
                        placeholder="e.g. Customer paid remaining balance via transfer"
                        required
                        style={{
                          width: "100%",
                          height: 38,
                          padding: "0 11px",
                          borderRadius: 8,
                          border: `1px solid ${editReasonError ? "#ef4444" : "#cbd5e1"}`,
                          fontSize: 13,
                          color: "#0f172a",
                          background: "#ffffff",
                          boxSizing: "border-box",
                        }}
                      />
                    </div>
                  </div>

                  {editReasonError && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#dc2626",
                      }}
                    >
                      <AlertCircle size={14} />
                      <span>{editReasonError}</span>
                    </div>
                  )}
                </div>

                {/* Row 6: Notes / Existing Audit Log */}
                <div>
                  <label
                    style={{
                      display: "block",
                      fontSize: 12,
                      fontWeight: 700,
                      color: "#334155",
                      marginBottom: 6,
                    }}
                  >
                    Transaction Notes &amp; Audit History (Optional)
                  </label>
                  <input
                    type="text"
                    value={editFormData.notes}
                    onChange={(e) =>
                      setEditFormData((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    placeholder="Transaction remarks or invoice notes"
                    style={{
                      width: "100%",
                      height: 40,
                      padding: "0 12px",
                      borderRadius: 9,
                      border: "1px solid #cbd5e1",
                      fontSize: 13.5,
                      color: "#0f172a",
                      background: "#ffffff",
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div
                style={{
                  padding: "14px 22px",
                  background: "#f8fafc",
                  borderTop: "1px solid #e2e8f0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: 10,
                  flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  onClick={() => setEditingSale(null)}
                  disabled={isSubmittingEdit}
                  style={{
                    height: 40,
                    padding: "0 16px",
                    borderRadius: 9,
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    color: "#334155",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  style={{
                    height: 40,
                    padding: "0 20px",
                    borderRadius: 9,
                    border: "none",
                    background: "linear-gradient(135deg, #064e3b 0%, #075544 100%)",
                    color: "#ffffff",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: isSubmittingEdit ? "not-allowed" : "pointer",
                    boxShadow: "0 4px 12px rgba(7, 85, 68, 0.25)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Check size={15} />
                  <span>{isSubmittingEdit ? "Saving Changes…" : "Save Changes"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── 7. NEW SALE MODAL TRIGGER ── */}
      {newSaleOpen && (
        <NewSaleDialog
          onSaved={(msg) => {
            setNewSaleSuccess(msg);
            void loadSales(true);
          }}
          onClose={() => setNewSaleOpen(false)}
        />
      )}
    </div>
  );
}