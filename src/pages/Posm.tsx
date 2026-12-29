import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Mail,
  MapPin,
  Megaphone,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  Warehouse,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { Skeleton } from "../components/ui/Skeleton";
import { getOutlets, type Outlet } from "../services/referenceService";
import { loadUserAccounts, type UserAccount } from "../services/userManagementService";
import {
  POSM_CATEGORIES,
  POSM_DISPATCH_METHODS,
  POSM_LOCATION_TYPE_LABELS,
  POSM_UNITS,
  createPosmItem,
  createPosmStorageLocation,
  dispatchPosmMaterial,
  fetchPosmData,
  formatPosmCurrency,
  receivePosmStock,
  transferPosmStock,
  updatePosmMovementStatus,
  updatePosmStorageLocation,
  type PosmItem,
  type PosmLocationType,
  type PosmMovement,
  type PosmMovementStatus,
  type PosmStock,
  type PosmStorageLocation,
  type PosmToType,
} from "../services/posmService";
import { sendPosmDispatchEmail } from "../services/posmDispatchEmailService";

type PosmTab = "overview" | "inventory" | "dispatch" | "history" | "promotions";

const STATUS_BADGE: Record<PosmMovementStatus, { label: string; bg: string; color: string }> = {
  dispatched: { label: "Dispatched", bg: "#eff6ff", color: "#1d4ed8" },
  in_transit: { label: "In Transit", bg: "#fefce8", color: "#a16207" },
  delivered: { label: "Delivered", bg: "#ecfdf5", color: "#047857" },
  returned: { label: "Returned", bg: "#fef2f2", color: "#b91c1c" },
  completed: { label: "Completed", bg: "#ecfdf5", color: "#047857" },
};

const cardStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 14,
  padding: 18,
  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 11px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  fontSize: 13.5,
  background: "#ffffff",
  color: "#0f172a",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 5,
  fontSize: 12.5,
  fontWeight: 600,
  color: "#334155",
};

export default function Posm() {
  const { staff } = useAuth();
  const [activeTab, setActiveTab] = useState<PosmTab>("overview");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [locations, setLocations] = useState<PosmStorageLocation[]>([]);
  const [items, setItems] = useState<PosmItem[]>([]);
  const [stock, setStock] = useState<PosmStock[]>([]);
  const [movements, setMovements] = useState<PosmMovement[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [staffList, setStaffList] = useState<UserAccount[]>([]);

  // Filters & Pagination
  const [invSearch, setInvSearch] = useState("");
  const [invCategory, setInvCategory] = useState("All");
  const [invLocationFilter, setInvLocationFilter] = useState("All");
  const [invStatusFilter, setInvStatusFilter] = useState("All");
  const [invPage, setInvPage] = useState(1);

  const [histSearch, setHistSearch] = useState("");
  const [histType, setHistType] = useState("All");
  const [histPromo, setHistPromo] = useState("All");
  const [histStatus, setHistStatus] = useState("All");
  const [histPage, setHistPage] = useState(1);
  const pageSize = 10;

  // Modals
  const [showAddItem, setShowAddItem] = useState(false);
  const [showReceive, setShowReceive] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showLocations, setShowLocations] = useState(false);
  const [emailMovement, setEmailMovement] = useState<PosmMovement | null>(null);
  const [emailModalForm, setEmailModalForm] = useState({ to: "", cc: "", notes: "" });
  const [sendingEmail, setSendingEmail] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Add Item form
  const [newItem, setNewItem] = useState({
    sku: "",
    name: "",
    category: "Display",
    unit: "pcs",
    unit_cost: "",
    reorder_level: "10",
    description: "",
  });

  // Receive Stock form
  const [receiveForm, setReceiveForm] = useState({
    item_id: "",
    location_id: "",
    quantity: "",
    unit_cost: "",
    reference_no: "",
    promotion_name: "",
    notes: "",
  });

  // Transfer form
  const [transferForm, setTransferForm] = useState({
    item_id: "",
    from_location_id: "",
    to_location_id: "",
    quantity: "",
    dispatch_method: POSM_DISPATCH_METHODS[0],
    waybill_no: "",
    promotion_name: "",
    notes: "",
  });

  // Add Storage Location form
  const [locForm, setLocForm] = useState({
    code: "",
    name: "",
    location_type: "regional_hub" as PosmLocationType,
    region_name: "",
    address: "",
    contact_name: "",
    contact_phone: "",
  });

  // Dispatch form
  const [dispatchForm, setDispatchForm] = useState({
    item_id: "",
    from_location_id: "",
    quantity: "",
    to_type: "outlet" as PosmToType,
    to_outlet_id: "",
    to_region: "",
    to_staff_id: "",
    to_label: "",
    dispatch_method: POSM_DISPATCH_METHODS[0],
    waybill_no: "",
    recipient_name: "",
    recipient_phone: "",
    recipient_email: "",
    cc_email: "",
    send_email: true,
    promotion_name: "",
    status: "dispatched" as PosmMovementStatus,
    notes: "",
  });

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 5000);
  };

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [posm, outletRows, userRows] = await Promise.all([
        fetchPosmData(),
        getOutlets().catch(() => [] as Outlet[]),
        loadUserAccounts().catch(() => [] as UserAccount[]),
      ]);
      setLocations(posm.locations);
      setItems(posm.items);
      setStock(posm.stock);
      setMovements(posm.movements);
      setOutlets(outletRows);
      setStaffList(userRows);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load POSM data from Supabase.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Maps
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const locById = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const activeLocations = useMemo(() => locations.filter((l) => l.is_active), [locations]);

  const stockByItem = useMemo(() => {
    const map = new Map<string, { total: number; breakdown: { locationId: string; locationName: string; qty: number }[] }>();
    stock.forEach((s) => {
      const locName = locById.get(s.location_id)?.name || "Unknown Location";
      const curr = map.get(s.item_id) || { total: 0, breakdown: [] };
      curr.total += s.quantity_on_hand;
      if (s.quantity_on_hand > 0) {
        curr.breakdown.push({ locationId: s.location_id, locationName: locName, qty: s.quantity_on_hand });
      }
      map.set(s.item_id, curr);
    });
    return map;
  }, [stock, locById]);

  const getAvailableAt = useCallback(
    (itemId: string, locationId: string) => {
      if (!itemId || !locationId) return 0;
      return (
        stock.find((s) => s.item_id === itemId && s.location_id === locationId)
          ?.quantity_on_hand ?? 0
      );
    },
    [stock]
  );

  // Past promotion names for smart autocomplete
  const pastPromotions = useMemo(() => {
    const set = new Set<string>();
    movements.forEach((m) => {
      const name = (m.promotion_name || "").trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [movements]);

  const uniqueRegions = useMemo(() => {
    const set = new Set<string>();
    outlets.forEach((o) => {
      if (o.state) set.add(o.state);
      if (o.region) set.add(o.region);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [outlets]);

  // KPIs
  const kpis = useMemo(() => {
    let unitsOnHand = 0;
    let storageValue = 0;
    let lowStockCount = 0;

    items.forEach((item) => {
      const qty = stockByItem.get(item.id)?.total ?? 0;
      unitsOnHand += qty;
      storageValue += qty * item.unit_cost;
      if (item.is_active && qty <= item.reorder_level) lowStockCount += 1;
    });

    const dispatches = movements.filter((m) => m.movement_type === "dispatch");
    const dispatchedUnits = dispatches.reduce((sum, m) => sum + m.quantity, 0);
    const dispatchedValue = dispatches.reduce((sum, m) => sum + m.total_value, 0);

    return {
      totalSkus: items.filter((i) => i.is_active).length,
      unitsOnHand,
      storageValue,
      dispatchedUnits,
      dispatchedValue,
      lowStockCount,
      activePromotions: pastPromotions.length,
    };
  }, [items, stockByItem, movements, pastPromotions]);

  // Chart Data
  const stockByLocationChart = useMemo(() => {
    const map = new Map<string, { name: string; units: number; value: number }>();
    locations.forEach((l) => map.set(l.id, { name: l.name, units: 0, value: 0 }));
    stock.forEach((s) => {
      const entry = map.get(s.location_id);
      const item = itemById.get(s.item_id);
      if (entry && item) {
        entry.units += s.quantity_on_hand;
        entry.value += s.quantity_on_hand * item.unit_cost;
      }
    });
    return Array.from(map.values()).filter((e) => e.units > 0 || e.value > 0);
  }, [locations, stock, itemById]);

  const promoSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        promotion: string;
        dispatches: number;
        totalUnits: number;
        totalValue: number;
        destinations: Set<string>;
        items: Set<string>;
        lastDate: string;
      }
    >();
    movements
      .filter((m) => m.movement_type === "dispatch")
      .forEach((m) => {
        const promo = (m.promotion_name || "Unassigned / General").trim();
        const curr = map.get(promo) || {
          promotion: promo,
          dispatches: 0,
          totalUnits: 0,
          totalValue: 0,
          destinations: new Set<string>(),
          items: new Set<string>(),
          lastDate: m.created_at,
        };
        curr.dispatches += 1;
        curr.totalUnits += m.quantity;
        curr.totalValue += m.total_value;
        if (m.to_label) curr.destinations.add(m.to_label);
        const itemName = itemById.get(m.item_id)?.name;
        if (itemName) curr.items.add(itemName);
        if (m.created_at > curr.lastDate) curr.lastDate = m.created_at;
        map.set(promo, curr);
      });
    return Array.from(map.values()).sort((a, b) => b.totalValue - a.totalValue);
  }, [movements, itemById]);

  // Filtered Inventory
  const filteredItems = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (invCategory !== "All" && item.category !== invCategory) return false;
      const info = stockByItem.get(item.id) || { total: 0, breakdown: [] };
      if (invLocationFilter !== "All") {
        const atLoc = info.breakdown.find((b) => b.locationId === invLocationFilter)?.qty ?? 0;
        if (atLoc <= 0) return false;
      }
      if (invStatusFilter === "Low" && !(info.total > 0 && info.total <= item.reorder_level)) return false;
      if (invStatusFilter === "Out" && info.total > 0) return false;
      if (invStatusFilter === "InStock" && info.total <= item.reorder_level) return false;
      if (q) {
        const matchText = `${item.sku} ${item.name} ${item.category} ${info.breakdown.map((b) => b.locationName).join(" ")}`.toLowerCase();
        if (!matchText.includes(q)) return false;
      }
      return true;
    });
  }, [items, invSearch, invCategory, invLocationFilter, invStatusFilter, stockByItem]);

  const invTotalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const paginatedItems = filteredItems.slice((invPage - 1) * pageSize, invPage * pageSize);

  // Filtered History
  const filteredMovements = useMemo(() => {
    const q = histSearch.trim().toLowerCase();
    return movements.filter((m) => {
      if (histType !== "All" && m.movement_type !== histType) return false;
      if (histStatus !== "All" && m.status !== histStatus) return false;
      if (histPromo !== "All" && (m.promotion_name || "") !== histPromo) return false;
      if (q) {
        const item = itemById.get(m.item_id);
        const fromLoc = m.from_location_id ? locById.get(m.from_location_id)?.name : "";
        const text = `${m.reference_no} ${item?.name || ""} ${item?.sku || ""} ${m.promotion_name || ""} ${m.to_label || ""} ${fromLoc || ""} ${m.dispatch_method || ""} ${m.waybill_or_tracking_no || ""} ${m.recipient_name || ""}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [movements, histSearch, histType, histStatus, histPromo, itemById, locById]);

  const histTotalPages = Math.max(1, Math.ceil(filteredMovements.length / pageSize));
  const paginatedMovements = filteredMovements.slice((histPage - 1) * pageSize, histPage * pageSize);

  // Handlers
  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newItem.sku.trim() || !newItem.name.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      await createPosmItem({
        sku: newItem.sku,
        name: newItem.name,
        category: newItem.category,
        unit: newItem.unit,
        unit_cost: Number(newItem.unit_cost || 0),
        reorder_level: Number(newItem.reorder_level || 10),
        description: newItem.description,
        actor_id: staff?.id || null,
        actor_name: staff?.name || "Trade Marketing",
      });
      setShowAddItem(false);
      setNewItem({ sku: "", name: "", category: "Display", unit: "pcs", unit_cost: "", reorder_level: "10", description: "" });
      showToast("POSM material added to catalog.");
      await loadAll(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create POSM item.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!receiveForm.item_id || !receiveForm.location_id || Number(receiveForm.quantity) <= 0) return;
    setSubmitting(true);
    setError("");
    try {
      await receivePosmStock({
        item_id: receiveForm.item_id,
        location_id: receiveForm.location_id,
        quantity: Number(receiveForm.quantity),
        unit_cost: receiveForm.unit_cost !== "" ? Number(receiveForm.unit_cost) : undefined,
        reference_no: receiveForm.reference_no || undefined,
        promotion_name: receiveForm.promotion_name || undefined,
        notes: receiveForm.notes || undefined,
        actor_id: staff?.id || null,
        actor_name: staff?.name || "Trade Marketing",
      });
      setShowReceive(false);
      setReceiveForm({ item_id: "", location_id: "", quantity: "", unit_cost: "", reference_no: "", promotion_name: "", notes: "" });
      showToast("Stock received and recorded in Supabase.");
      await loadAll(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to receive stock.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!transferForm.item_id || !transferForm.from_location_id || !transferForm.to_location_id) return;
    setSubmitting(true);
    setError("");
    try {
      await transferPosmStock({
        item_id: transferForm.item_id,
        from_location_id: transferForm.from_location_id,
        to_location_id: transferForm.to_location_id,
        quantity: Number(transferForm.quantity),
        dispatch_method: transferForm.dispatch_method,
        waybill_no: transferForm.waybill_no || undefined,
        promotion_name: transferForm.promotion_name || undefined,
        notes: transferForm.notes || undefined,
        actor_id: staff?.id || null,
        actor_name: staff?.name || "Trade Marketing",
      });
      setShowTransfer(false);
      setTransferForm({ item_id: "", from_location_id: "", to_location_id: "", quantity: "", dispatch_method: POSM_DISPATCH_METHODS[0], waybill_no: "", promotion_name: "", notes: "" });
      showToast("POSM stock transferred successfully.");
      await loadAll(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to transfer stock.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!locForm.code.trim() || !locForm.name.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      await createPosmStorageLocation(locForm);
      setLocForm({ code: "", name: "", location_type: "regional_hub", region_name: "", address: "", contact_name: "", contact_phone: "" });
      showToast("POSM storage location added.");
      await loadAll(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add storage location.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleLocation(loc: PosmStorageLocation) {
    try {
      await updatePosmStorageLocation(loc.id, { is_active: !loc.is_active });
      await loadAll(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update storage location.");
    }
  }

  async function handleDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!dispatchForm.item_id || !dispatchForm.from_location_id || Number(dispatchForm.quantity) <= 0) {
      setError("Please select a material, source storage location, and valid quantity.");
      return;
    }

    let toLabel = dispatchForm.to_label.trim();
    if (dispatchForm.to_type === "outlet") {
      const o = outlets.find((x) => x.id === dispatchForm.to_outlet_id);
      if (!o) {
        setError("Please select the destination outlet.");
        return;
      }
      toLabel = o.name;
    } else if (dispatchForm.to_type === "region") {
      if (!dispatchForm.to_region) {
        setError("Please select the destination region.");
        return;
      }
      toLabel = dispatchForm.to_region;
    } else if (dispatchForm.to_type === "staff") {
      const u = staffList.find((x) => x.id === dispatchForm.to_staff_id);
      if (!u) {
        setError("Please select the recipient staff member.");
        return;
      }
      toLabel = u.name;
    } else if (!toLabel) {
      setError("Please enter the destination name.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const res = await dispatchPosmMaterial({
        item_id: dispatchForm.item_id,
        from_location_id: dispatchForm.from_location_id,
        quantity: Number(dispatchForm.quantity),
        to_type: dispatchForm.to_type,
        to_label: toLabel,
        to_outlet_id: dispatchForm.to_type === "outlet" ? dispatchForm.to_outlet_id : null,
        to_region: dispatchForm.to_type === "region" ? dispatchForm.to_region : null,
        to_staff_id: dispatchForm.to_type === "staff" ? dispatchForm.to_staff_id : null,
        dispatch_method: dispatchForm.dispatch_method,
        waybill_no: dispatchForm.waybill_no,
        recipient_name: dispatchForm.recipient_name,
        recipient_phone: dispatchForm.recipient_phone,
        promotion_name: dispatchForm.promotion_name,
        status: dispatchForm.status,
        notes: dispatchForm.notes,
        actor_id: staff?.id || null,
        actor_name: staff?.name || "Trade Marketing",
      });

      const refNo = res?.reference_no || "Saved";
      let emailNote = "";
      if (dispatchForm.send_email && dispatchForm.recipient_email.trim()) {
        const sentItem = itemById.get(dispatchForm.item_id);
        const fromLocName = locById.get(dispatchForm.from_location_id)?.name || "POSM Store";
        const emailRes = await sendPosmDispatchEmail({
          to: dispatchForm.recipient_email.trim(),
          cc: dispatchForm.cc_email.trim() || undefined,
          referenceNo: refNo,
          itemName: sentItem?.name || "POSM Material",
          itemSku: sentItem?.sku,
          quantity: Number(dispatchForm.quantity),
          unit: sentItem?.unit || "pcs",
          unitCost: sentItem?.unit_cost ?? 0,
          totalValue: Number(res?.total_value ?? Number(dispatchForm.quantity) * (sentItem?.unit_cost ?? 0)),
          fromLocation: fromLocName,
          toLabel,
          dispatchMethod: dispatchForm.dispatch_method,
          waybillNo: dispatchForm.waybill_no,
          promotionName: dispatchForm.promotion_name,
          recipientName: dispatchForm.recipient_name,
          recipientPhone: dispatchForm.recipient_phone,
          status: dispatchForm.status,
          notes: dispatchForm.notes,
          dispatchedByName: staff?.name || "Trade Marketing",
          dispatchedByEmail: staff?.email || null,
        });
        emailNote = emailRes.success
          ? ` • Emailed ${dispatchForm.recipient_email.trim()}`
          : ` • Email failed: ${emailRes.message}`;
      }

      setDispatchForm({
        item_id: "",
        from_location_id: "",
        quantity: "",
        to_type: "outlet",
        to_outlet_id: "",
        to_region: "",
        to_staff_id: "",
        to_label: "",
        dispatch_method: POSM_DISPATCH_METHODS[0],
        waybill_no: "",
        recipient_name: "",
        recipient_phone: "",
        recipient_email: "",
        cc_email: "",
        send_email: true,
        promotion_name: "",
        status: "dispatched",
        notes: "",
      });
      showToast(`Dispatched! Ref: ${refNo} · Left in store: ${res?.quantity_left ?? ""}${emailNote}`);
      await loadAll(true);
      setActiveTab("history");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to dispatch POSM material.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(mvId: string, status: PosmMovementStatus) {
    try {
      await updatePosmMovementStatus(mvId, status);
      setMovements((curr) => curr.map((m) => (m.id === mvId ? { ...m, status } : m)));
      showToast(`Status updated to ${STATUS_BADGE[status].label}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update status.");
    }
  }

  async function handleSendHistoryEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!emailMovement || !emailModalForm.to.trim()) return;
    setSendingEmail(true);
    setError("");
    try {
      const item = itemById.get(emailMovement.item_id);
      const fromLoc = emailMovement.from_location_id
        ? locById.get(emailMovement.from_location_id)?.name || "POSM Store"
        : "POSM Store";
      const toLabel =
        emailMovement.to_label ||
        (emailMovement.to_location_id ? locById.get(emailMovement.to_location_id)?.name : "") ||
        "—";
      const res = await sendPosmDispatchEmail({
        to: emailModalForm.to.trim(),
        cc: emailModalForm.cc.trim() || undefined,
        referenceNo: emailMovement.reference_no,
        itemName: item?.name || "POSM Material",
        itemSku: item?.sku,
        quantity: emailMovement.quantity,
        unit: item?.unit || "pcs",
        unitCost: emailMovement.unit_cost,
        totalValue: emailMovement.total_value,
        fromLocation: fromLoc,
        toLabel,
        dispatchMethod: emailMovement.dispatch_method,
        waybillNo: emailMovement.waybill_or_tracking_no,
        promotionName: emailMovement.promotion_name,
        recipientName: emailMovement.recipient_name,
        recipientPhone: emailMovement.recipient_phone,
        status: emailMovement.status,
        notes: emailModalForm.notes.trim() || emailMovement.notes,
        dispatchedByName: staff?.name || "Trade Marketing",
        dispatchedByEmail: staff?.email || null,
        dispatchedAt: emailMovement.created_at,
      });
      if (res.success) {
        showToast(res.message);
        setEmailMovement(null);
        setEmailModalForm({ to: "", cc: "", notes: "" });
      } else {
        setError(res.message);
      }
    } finally {
      setSendingEmail(false);
    }
  }

  function handleShareWhatsApp(m: PosmMovement) {
    const item = itemById.get(m.item_id);
    const fromLoc = m.from_location_id ? locById.get(m.from_location_id)?.name : "—";
    const text = [
      `*POSM Dispatch Update*`,
      `Ref: ${m.reference_no}`,
      `Item: ${item?.name || "Material"} (${m.quantity} ${item?.unit || "pcs"})`,
      `Value: ${formatPosmCurrency(m.total_value)}`,
      `From: ${fromLoc}`,
      `To: ${m.to_label || "—"}`,
      `Promotion: ${m.promotion_name || "General"}`,
      `Method: ${m.dispatch_method || "—"}${m.waybill_or_tracking_no ? ` (Waybill: ${m.waybill_or_tracking_no})` : ""}`,
      `Status: ${STATUS_BADGE[m.status]?.label || m.status}`,
    ].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  function exportHistoryCsv() {
    const header = [
      "Reference",
      "Date",
      "Type",
      "Item SKU",
      "Item Name",
      "Quantity",
      "Unit Cost (NGN)",
      "Total Value (NGN)",
      "From Storage",
      "Sent To",
      "Dispatch Method",
      "Waybill/Tracking",
      "Promotion",
      "Recipient",
      "Status",
    ];
    const rows = filteredMovements.map((m) => {
      const item = itemById.get(m.item_id);
      return [
        m.reference_no,
        m.created_at.slice(0, 10),
        m.movement_type,
        item?.sku || "",
        item?.name || "",
        m.quantity,
        m.unit_cost,
        m.total_value,
        m.from_location_id ? locById.get(m.from_location_id)?.name || "" : "",
        m.to_label || "",
        m.dispatch_method || "",
        m.waybill_or_tracking_no || "",
        m.promotion_name || "",
        m.recipient_name || "",
        m.status,
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(",");
    });
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `posm-movements-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const dispatchAvailable = getAvailableAt(dispatchForm.item_id, dispatchForm.from_location_id);
  const dispatchSelectedItem = itemById.get(dispatchForm.item_id);
  const dispatchEstimatedValue =
    dispatchSelectedItem && Number(dispatchForm.quantity) > 0
      ? Number(dispatchForm.quantity) * dispatchSelectedItem.unit_cost
      : 0;

  if (loading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 32 }}>
        <Skeleton height={116} borderRadius={16} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} height={96} borderRadius={14} />
          ))}
        </div>
        <Skeleton height={340} borderRadius={14} />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, paddingBottom: 36 }}>
      {/* Shared smart autocomplete for promotions */}
      <datalist id="posm-promotions-list">
        {pastPromotions.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

      {/* ── Hero Banner (App Brand Forest Green) ── */}
      <div
        style={{
          background: "linear-gradient(135deg, #064e3b 0%, #055a44 60%, #047857 100%)",
          borderRadius: 16,
          padding: "22px 24px",
          color: "#ffffff",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          boxShadow: "0 10px 26px rgba(6, 78, 59, 0.22)",
        }}
      >
        <div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", padding: "4px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 8 }}>
            <Megaphone size={12} />
            <span>TMM • Admin • NSM Access</span>
          </div>
          <h1 style={{ margin: 0, fontSize: "clamp(20px, 3vw, 26px)", fontWeight: 800, letterSpacing: "-0.02em" }}>
            Point of Sales Materials (POSM)
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "rgba(255,255,255,0.88)" }}>
            Track promotional materials, storage locations, dispatch methods, active campaigns, balances, and campaign value.
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setShowLocations(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(255,255,255,0.16)", color: "#ffffff", border: "1px solid rgba(255,255,255,0.28)", borderRadius: 10, padding: "9px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            <Warehouse size={15} />
            <span>Storage List ({locations.length})</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#ffffff", color: "#064e3b", border: 0, borderRadius: 10, padding: "9px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
          >
            <RefreshCw size={15} className={refreshing ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {notice && (
        <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#065f46", padding: "11px 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 600 }}>
          <CheckCircle2 size={17} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", padding: "11px 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 600 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertTriangle size={17} />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError("")} style={{ border: 0, background: "transparent", color: "#b91c1c", cursor: "pointer" }}>
            <X size={16} />
          </button>
        </div>
      )}

      {/* ── KPI Strip ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
        {[
          { label: "Active POSM SKUs", value: kpis.totalSkus.toLocaleString(), sub: `${activeLocations.length} active stores`, accent: "#047857" },
          { label: "Units in Storage", value: kpis.unitsOnHand.toLocaleString(), sub: "Across all POSM locations", accent: "#0f766e" },
          { label: "Storage Stock Value", value: formatPosmCurrency(kpis.storageValue), sub: "Remaining inventory value", accent: "#1d4ed8" },
          { label: "Total Dispatched", value: formatPosmCurrency(kpis.dispatchedValue), sub: `${kpis.dispatchedUnits.toLocaleString()} units sent out`, accent: "#7c3aed" },
          { label: "Low / Out of Stock", value: kpis.lowStockCount.toLocaleString(), sub: `${kpis.activePromotions} tracked promotions`, accent: kpis.lowStockCount > 0 ? "#dc2626" : "#047857" },
        ].map((k) => (
          <div key={k.label} style={{ ...cardStyle, borderTop: `3px solid ${k.accent}` }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" }}>{k.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", marginTop: 6 }}>{k.value}</div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* ── Tabs Bar ── */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(
          [
            ["overview", "Overview", BarChart3],
            ["inventory", "Inventory & Storage", Boxes],
            ["dispatch", "Record Dispatch", Send],
            ["history", "Movement History", History],
            ["promotions", "Promotions Summary", Megaphone],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 15px",
                borderRadius: 10,
                border: active ? "1.5px solid #047857" : "1px solid #e2e8f0",
                background: active ? "#ecfdf5" : "#ffffff",
                color: active ? "#065f46" : "#334155",
                fontSize: 13,
                fontWeight: active ? 700 : 600,
                cursor: "pointer",
              }}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* ── TAB 1: OVERVIEW ── */}
      {activeTab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
          <div style={cardStyle}>
            <h3 style={{ margin: "0 0 4px", fontSize: 15, color: "#0f172a" }}>Units Stored by Location</h3>
            <p style={{ margin: "0 0 14px", fontSize: 12.5, color: "#64748b" }}>Live distribution across POSM storage locations</p>
            {stockByLocationChart.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>No stock recorded yet. Add a material and receive stock to see charts.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {(() => {
                  const maxUnits = Math.max(1, ...stockByLocationChart.map((d) => d.units));
                  return stockByLocationChart.map((d) => (
                    <div key={d.name}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, color: "#334155" }}>{d.name}</span>
                        <span style={{ fontWeight: 700, color: "#064e3b" }}>{d.units.toLocaleString()} units ({formatPosmCurrency(d.value)})</span>
                      </div>
                      <div style={{ height: 10, borderRadius: 999, background: "#f1f5f9", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${Math.max(4, Math.round((d.units / maxUnits) * 100))}%`, borderRadius: 999, background: "linear-gradient(90deg, #064e3b 0%, #10b981 100%)" }} />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <h3 style={{ margin: "0 0 4px", fontSize: 15, color: "#0f172a" }}>Campaign Spend by Promotion</h3>
            <p style={{ margin: "0 0 14px", fontSize: 12.5, color: "#64748b" }}>Total dispatched POSM value (₦)</p>
            {promoSummary.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>No dispatches logged yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {(() => {
                  const topPromos = promoSummary.slice(0, 6);
                  const maxVal = Math.max(1, ...topPromos.map((d) => d.totalValue));
                  return topPromos.map((d) => (
                    <div key={d.promotion}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, color: "#334155" }}>{d.promotion}</span>
                        <span style={{ fontWeight: 700, color: "#047857" }}>{formatPosmCurrency(d.totalValue)} ({d.totalUnits.toLocaleString()} units)</span>
                      </div>
                      <div style={{ height: 10, borderRadius: 999, background: "#f1f5f9", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${Math.max(4, Math.round((d.totalValue / maxVal) * 100))}%`, borderRadius: 999, background: "linear-gradient(90deg, #065f46 0%, #059669 100%)" }} />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}
          </div>

          <div style={{ ...cardStyle, gridColumn: "1 / -1" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, color: "#0f172a" }}>Recent POSM Activity</h3>
              <button type="button" onClick={() => setActiveTab("history")} style={{ border: 0, background: "transparent", color: "#047857", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
                View All →
              </button>
            </div>
            {movements.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>No movements recorded yet.</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: "#64748b", borderBottom: "1px solid #e2e8f0" }}>
                      <th style={{ padding: "8px 6px" }}>Ref</th>
                      <th style={{ padding: "8px 6px" }}>Type</th>
                      <th style={{ padding: "8px 6px" }}>Material</th>
                      <th style={{ padding: "8px 6px" }}>Qty / Value</th>
                      <th style={{ padding: "8px 6px" }}>To / Promotion</th>
                      <th style={{ padding: "8px 6px" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.slice(0, 5).map((m) => {
                      const item = itemById.get(m.item_id);
                      const badge = STATUS_BADGE[m.status] || STATUS_BADGE.completed;
                      return (
                        <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "10px 6px", fontWeight: 600 }}>{m.reference_no}</td>
                          <td style={{ padding: "10px 6px", textTransform: "capitalize" }}>{m.movement_type}</td>
                          <td style={{ padding: "10px 6px" }}>{item?.name || "—"}</td>
                          <td style={{ padding: "10px 6px" }}>{m.quantity} {item?.unit || ""} · <strong>{formatPosmCurrency(m.total_value)}</strong></td>
                          <td style={{ padding: "10px 6px" }}>{m.to_label || "—"} {m.promotion_name ? <span style={{ color: "#047857", fontWeight: 600 }}>• {m.promotion_name}</span> : null}</td>
                          <td style={{ padding: "10px 6px" }}>
                            <span style={{ background: badge.bg, color: badge.color, padding: "3px 8px", borderRadius: 999, fontSize: 11.5, fontWeight: 700 }}>{badge.label}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 2: INVENTORY & STORAGE ── */}
      {activeTab === "inventory" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, color: "#0f172a" }}>POSM Catalog &amp; Current Storage Balances</h3>
              <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "#64748b" }}>See exactly what is left and which storage location holds each promotional item.</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => setShowAddItem(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#064e3b", color: "#fff", border: 0, borderRadius: 8, padding: "8px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                <Plus size={15} /> Add Material
              </button>
              <button type="button" onClick={() => setShowReceive(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", borderRadius: 8, padding: "8px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                <PackagePlus size={15} /> Receive Stock
              </button>
              <button type="button" onClick={() => setShowTransfer(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe", borderRadius: 8, padding: "8px 13px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                <ArrowRightLeft size={15} /> Transfer
              </button>
            </div>
          </div>

          {/* Filters */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginBottom: 14 }}>
            <div style={{ position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={invSearch} onChange={(e) => { setInvSearch(e.target.value); setInvPage(1); }} placeholder="Search SKU, name, store..." style={{ ...inputStyle, paddingLeft: 30 }} />
            </div>
            <select value={invCategory} onChange={(e) => { setInvCategory(e.target.value); setInvPage(1); }} style={inputStyle}>
              <option value="All">All Categories</option>
              {POSM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={invLocationFilter} onChange={(e) => { setInvLocationFilter(e.target.value); setInvPage(1); }} style={inputStyle}>
              <option value="All">All Storage Locations</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select value={invStatusFilter} onChange={(e) => { setInvStatusFilter(e.target.value); setInvPage(1); }} style={inputStyle}>
              <option value="All">All Stock Statuses</option>
              <option value="InStock">Healthy Stock</option>
              <option value="Low">Low Stock</option>
              <option value="Out">Out of Stock</option>
            </select>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", color: "#64748b", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "10px 8px" }}>SKU / Material</th>
                  <th style={{ padding: "10px 8px" }}>Category</th>
                  <th style={{ padding: "10px 8px" }}>Unit Cost</th>
                  <th style={{ padding: "10px 8px" }}>Qty Left</th>
                  <th style={{ padding: "10px 8px" }}>Stock Value</th>
                  <th style={{ padding: "10px 8px" }}>Where Currently Stored</th>
                  <th style={{ padding: "10px 8px" }}>Health</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 28, textAlign: "center", color: "#94a3b8" }}>
                      No POSM materials found. Click <strong>Add Material</strong> to start cataloging promotional items.
                    </td>
                  </tr>
                ) : (
                  paginatedItems.map((item) => {
                    const info = stockByItem.get(item.id) || { total: 0, breakdown: [] };
                    const isOut = info.total === 0;
                    const isLow = info.total > 0 && info.total <= item.reorder_level;
                    return (
                      <tr key={item.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "11px 8px" }}>
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>{item.name}</div>
                          <div style={{ fontSize: 11.5, color: "#64748b" }}>{item.sku} • Reorder ≤ {item.reorder_level} {item.unit}</div>
                        </td>
                        <td style={{ padding: "11px 8px" }}>{item.category}</td>
                        <td style={{ padding: "11px 8px" }}>{formatPosmCurrency(item.unit_cost)}</td>
                        <td style={{ padding: "11px 8px", fontWeight: 800, color: isOut ? "#dc2626" : "#0f172a" }}>
                          {info.total.toLocaleString()} {item.unit}
                        </td>
                        <td style={{ padding: "11px 8px", fontWeight: 600 }}>{formatPosmCurrency(info.total * item.unit_cost)}</td>
                        <td style={{ padding: "11px 8px" }}>
                          {info.breakdown.length === 0 ? (
                            <span style={{ color: "#94a3b8", fontSize: 12 }}>None stored</span>
                          ) : (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                              {info.breakdown.map((b) => (
                                <span key={b.locationId} style={{ background: "#f1f5f9", color: "#334155", padding: "2px 8px", borderRadius: 999, fontSize: 11.5, fontWeight: 600 }}>
                                  <MapPin size={10} style={{ verticalAlign: "middle", marginRight: 3 }} />
                                  {b.locationName}: {b.qty}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "11px 8px" }}>
                          <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, background: isOut ? "#fef2f2" : isLow ? "#fefce8" : "#ecfdf5", color: isOut ? "#b91c1c" : isLow ? "#a16207" : "#047857" }}>
                            {isOut ? "Out of Stock" : isLow ? "Low Stock" : "In Stock"}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar page={invPage} totalPages={invTotalPages} totalItems={filteredItems.length} onPageChange={setInvPage} />
        </div>
      )}

      {/* ── TAB 3: RECORD DISPATCH ── */}
      {activeTab === "dispatch" && (
        <div style={{ ...cardStyle, maxWidth: 820 }}>
          <h3 style={{ margin: 0, fontSize: 16, color: "#0f172a" }}>Record POSM Dispatch</h3>
          <p style={{ margin: "4px 0 18px", fontSize: 12.5, color: "#64748b" }}>
            Send promotional materials to an outlet, region, or staff member. Stock deducts atomically from the selected POSM store.
          </p>

          <form onSubmit={handleDispatch} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
              <label style={labelStyle}>
                Promotional Material *
                <select value={dispatchForm.item_id} onChange={(e) => setDispatchForm({ ...dispatchForm, item_id: e.target.value })} required style={inputStyle}>
                  <option value="">Select POSM item...</option>
                  {items.filter((i) => i.is_active).map((i) => (
                    <option key={i.id} value={i.id}>{i.name} ({i.sku}) — {formatPosmCurrency(i.unit_cost)}/{i.unit}</option>
                  ))}
                </select>
              </label>

              <label style={labelStyle}>
                From Storage Location *
                <select value={dispatchForm.from_location_id} onChange={(e) => setDispatchForm({ ...dispatchForm, from_location_id: e.target.value })} required style={inputStyle}>
                  <option value="">Select source store...</option>
                  {activeLocations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name} ({l.code})</option>
                  ))}
                </select>
              </label>
            </div>

            {dispatchForm.item_id && dispatchForm.from_location_id && (
              <div style={{ background: dispatchAvailable > 0 ? "#ecfdf5" : "#fef2f2", border: `1px solid ${dispatchAvailable > 0 ? "#a7f3d0" : "#fecaca"}`, borderRadius: 10, padding: "10px 14px", fontSize: 13, fontWeight: 700, color: dispatchAvailable > 0 ? "#065f46" : "#b91c1c", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <span>Available at selected store: {dispatchAvailable.toLocaleString()} {dispatchSelectedItem?.unit || "units"}</span>
                {dispatchEstimatedValue > 0 && <span>Estimated Dispatch Value: {formatPosmCurrency(dispatchEstimatedValue)}</span>}
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <label style={labelStyle}>
                Quantity to Send *
                <input type="number" min={1} max={dispatchAvailable > 0 ? dispatchAvailable : undefined} value={dispatchForm.quantity} onChange={(e) => setDispatchForm({ ...dispatchForm, quantity: e.target.value })} required style={inputStyle} placeholder="e.g. 20" />
              </label>

              <label style={labelStyle}>
                Promotion / Campaign (Autocomplete)
                <input list="posm-promotions-list" value={dispatchForm.promotion_name} onChange={(e) => setDispatchForm({ ...dispatchForm, promotion_name: e.target.value })} style={inputStyle} placeholder="e.g. Festive Trade Push 2026" />
              </label>

              <label style={labelStyle}>
                Dispatch Status
                <select value={dispatchForm.status} onChange={(e) => setDispatchForm({ ...dispatchForm, status: e.target.value as PosmMovementStatus })} style={inputStyle}>
                  <option value="dispatched">Dispatched</option>
                  <option value="in_transit">In Transit</option>
                  <option value="delivered">Delivered</option>
                </select>
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <label style={labelStyle}>
                Send To (Destination Type) *
                <select value={dispatchForm.to_type} onChange={(e) => setDispatchForm({ ...dispatchForm, to_type: e.target.value as PosmToType })} style={inputStyle}>
                  <option value="outlet">Retail Outlet</option>
                  <option value="region">Region</option>
                  <option value="staff">Field Staff / BA</option>
                  <option value="other">Other Location / Event</option>
                </select>
              </label>

              {dispatchForm.to_type === "outlet" && (
                <label style={labelStyle}>
                  Destination Outlet *
                  <select value={dispatchForm.to_outlet_id} onChange={(e) => setDispatchForm({ ...dispatchForm, to_outlet_id: e.target.value })} required style={inputStyle}>
                    <option value="">Select outlet...</option>
                    {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}{o.state ? ` — ${o.state}` : ""}</option>)}
                  </select>
                </label>
              )}

              {dispatchForm.to_type === "region" && (
                <label style={labelStyle}>
                  Destination Region *
                  <select value={dispatchForm.to_region} onChange={(e) => setDispatchForm({ ...dispatchForm, to_region: e.target.value })} required style={inputStyle}>
                    <option value="">Select region...</option>
                    {uniqueRegions.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>
              )}

              {dispatchForm.to_type === "staff" && (
                <label style={labelStyle}>
                  Recipient Staff *
                  <select
                    value={dispatchForm.to_staff_id}
                    onChange={(e) => {
                      const picked = staffList.find((u) => u.id === e.target.value);
                      setDispatchForm({
                        ...dispatchForm,
                        to_staff_id: e.target.value,
                        recipient_name: dispatchForm.recipient_name || picked?.name || "",
                        recipient_phone: dispatchForm.recipient_phone || picked?.phone || "",
                        recipient_email: dispatchForm.recipient_email || picked?.email || "",
                      });
                    }}
                    required
                    style={inputStyle}
                  >
                    <option value="">Select staff...</option>
                    {staffList.filter((u) => u.is_active).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.region || "National"})</option>)}
                  </select>
                </label>
              )}

              {dispatchForm.to_type === "other" && (
                <label style={labelStyle}>
                  Destination Name *
                  <input value={dispatchForm.to_label} onChange={(e) => setDispatchForm({ ...dispatchForm, to_label: e.target.value })} required style={inputStyle} placeholder="e.g. Victoria Island Activation Booth" />
                </label>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
              <label style={labelStyle}>
                How Was It Sent? (Method)
                <select value={dispatchForm.dispatch_method} onChange={(e) => setDispatchForm({ ...dispatchForm, dispatch_method: e.target.value })} style={inputStyle}>
                  {POSM_DISPATCH_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>

              <label style={labelStyle}>
                Waybill / Tracking No.
                <input value={dispatchForm.waybill_no} onChange={(e) => setDispatchForm({ ...dispatchForm, waybill_no: e.target.value })} style={inputStyle} placeholder="e.g. GIG-44821" />
              </label>

              <label style={labelStyle}>
                Recipient Name
                <input value={dispatchForm.recipient_name} onChange={(e) => setDispatchForm({ ...dispatchForm, recipient_name: e.target.value })} style={inputStyle} placeholder="Contact receiving items" />
              </label>

              <label style={labelStyle}>
                Recipient Phone
                <input value={dispatchForm.recipient_phone} onChange={(e) => setDispatchForm({ ...dispatchForm, recipient_phone: e.target.value })} style={inputStyle} placeholder="080..." />
              </label>

              <label style={labelStyle}>
                Recipient Email (Dispatch Notice)
                <input type="email" value={dispatchForm.recipient_email} onChange={(e) => setDispatchForm({ ...dispatchForm, recipient_email: e.target.value })} style={inputStyle} placeholder="recipient@company.com" />
              </label>

              <label style={labelStyle}>
                CC Email (Optional)
                <input type="email" value={dispatchForm.cc_email} onChange={(e) => setDispatchForm({ ...dispatchForm, cc_email: e.target.value })} style={inputStyle} placeholder="manager@company.com" />
              </label>
            </div>

            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "#065f46", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={dispatchForm.send_email}
                onChange={(e) => setDispatchForm({ ...dispatchForm, send_email: e.target.checked })}
              />
              <span>Send email notification with full dispatch details upon saving</span>
            </label>

            <label style={labelStyle}>
              Notes
              <textarea value={dispatchForm.notes} onChange={(e) => setDispatchForm({ ...dispatchForm, notes: e.target.value })} rows={2} style={inputStyle} placeholder="Optional delivery or placement instructions..." />
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="submit" disabled={submitting} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: submitting ? "#6ee7b7" : "#047857", color: "#fff", border: 0, borderRadius: 10, padding: "11px 22px", fontSize: 14, fontWeight: 700, cursor: submitting ? "not-allowed" : "pointer" }}>
                <Send size={16} />
                <span>{submitting ? "Dispatching..." : "Confirm & Record Dispatch"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── TAB 4: MOVEMENT HISTORY ── */}
      {activeTab === "history" && (
        <div style={cardStyle}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, color: "#0f172a" }}>POSM Dispatch &amp; Movement Ledger</h3>
              <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "#64748b" }}>Full audit trail of receipts, transfers, and dispatches with WhatsApp sharing.</p>
            </div>
            <button type="button" onClick={exportHistoryCsv} disabled={!filteredMovements.length} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#f8fafc", color: "#0f172a", border: "1px solid #cbd5e1", borderRadius: 8, padding: "8px 13px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              <Download size={14} /> Export CSV ({filteredMovements.length})
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginBottom: 14 }}>
            <div style={{ position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "#94a3b8" }} />
              <input value={histSearch} onChange={(e) => { setHistSearch(e.target.value); setHistPage(1); }} placeholder="Search ref, item, promo..." style={{ ...inputStyle, paddingLeft: 30 }} />
            </div>
            <select value={histType} onChange={(e) => { setHistType(e.target.value); setHistPage(1); }} style={inputStyle}>
              <option value="All">All Movement Types</option>
              <option value="dispatch">Dispatch</option>
              <option value="receipt">Receipt</option>
              <option value="transfer">Transfer</option>
              <option value="return">Return</option>
            </select>
            <select value={histPromo} onChange={(e) => { setHistPromo(e.target.value); setHistPage(1); }} style={inputStyle}>
              <option value="All">All Promotions</option>
              {pastPromotions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={histStatus} onChange={(e) => { setHistStatus(e.target.value); setHistPage(1); }} style={inputStyle}>
              <option value="All">All Statuses</option>
              <option value="dispatched">Dispatched</option>
              <option value="in_transit">In Transit</option>
              <option value="delivered">Delivered</option>
              <option value="returned">Returned</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: "left", color: "#64748b", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "10px 6px" }}>Ref / Date</th>
                  <th style={{ padding: "10px 6px" }}>Material</th>
                  <th style={{ padding: "10px 6px" }}>Qty / Value</th>
                  <th style={{ padding: "10px 6px" }}>Route</th>
                  <th style={{ padding: "10px 6px" }}>How Sent</th>
                  <th style={{ padding: "10px 6px" }}>Promotion</th>
                  <th style={{ padding: "10px 6px" }}>Status</th>
                  <th style={{ padding: "10px 6px" }}>Share</th>
                </tr>
              </thead>
              <tbody>
                {paginatedMovements.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ padding: 28, textAlign: "center", color: "#94a3b8" }}>No movements match your filters.</td>
                  </tr>
                ) : (
                  paginatedMovements.map((m) => {
                    const item = itemById.get(m.item_id);
                    const fromLoc = m.from_location_id ? locById.get(m.from_location_id)?.name : null;
                    return (
                      <tr key={m.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "10px 6px" }}>
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>{m.reference_no}</div>
                          <div style={{ color: "#64748b", fontSize: 11 }}>{m.created_at.slice(0, 10)} • {m.movement_type}</div>
                        </td>
                        <td style={{ padding: "10px 6px", fontWeight: 600 }}>{item?.name || "—"}</td>
                        <td style={{ padding: "10px 6px" }}>
                          <div><strong>{m.quantity}</strong> {item?.unit || ""}</div>
                          <div style={{ color: "#047857", fontWeight: 600 }}>{formatPosmCurrency(m.total_value)}</div>
                        </td>
                        <td style={{ padding: "10px 6px" }}>
                          {fromLoc && <div style={{ color: "#64748b", fontSize: 11 }}>From: {fromLoc}</div>}
                          <div><strong>To:</strong> {m.to_label || (m.to_location_id ? locById.get(m.to_location_id)?.name : "—")}</div>
                        </td>
                        <td style={{ padding: "10px 6px" }}>
                          <div>{m.dispatch_method || "—"}</div>
                          {m.waybill_or_tracking_no && <div style={{ color: "#64748b", fontSize: 11 }}>#{m.waybill_or_tracking_no}</div>}
                        </td>
                        <td style={{ padding: "10px 6px" }}>{m.promotion_name || <span style={{ color: "#94a3b8" }}>—</span>}</td>
                        <td style={{ padding: "10px 6px" }}>
                          <select
                            value={m.status}
                            onChange={(e) => void handleStatusChange(m.id, e.target.value as PosmMovementStatus)}
                            style={{ padding: "4px 6px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 11.5, fontWeight: 600, background: STATUS_BADGE[m.status]?.bg, color: STATUS_BADGE[m.status]?.color }}
                          >
                            <option value="dispatched">Dispatched</option>
                            <option value="in_transit">In Transit</option>
                            <option value="delivered">Delivered</option>
                            <option value="returned">Returned</option>
                            <option value="completed">Completed</option>
                          </select>
                        </td>
                        <td style={{ padding: "10px 6px" }}>
                          <div style={{ display: "inline-flex", gap: 5 }}>
                            <button
                              type="button"
                              onClick={() => {
                                const staffMatch = m.to_staff_id ? staffList.find((u) => u.id === m.to_staff_id) : null;
                                setEmailMovement(m);
                                setEmailModalForm({
                                  to: staffMatch?.email || "",
                                  cc: "",
                                  notes: m.notes || "",
                                });
                              }}
                              title="Send dispatch details via Email"
                              style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid #bfdbfe", background: "#eff6ff", color: "#1d4ed8", borderRadius: 6, padding: "5px 8px", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}
                            >
                              <Mail size={12} /> Email
                            </button>
                            <button type="button" onClick={() => handleShareWhatsApp(m)} title="Share via WhatsApp" style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid #a7f3d0", background: "#ecfdf5", color: "#047857", borderRadius: 6, padding: "5px 8px", fontSize: 11.5, fontWeight: 700, cursor: "pointer" }}>
                              <Share2 size={12} /> WA
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar page={histPage} totalPages={histTotalPages} totalItems={filteredMovements.length} onPageChange={setHistPage} />
        </div>
      )}

      {/* ── TAB 5: PROMOTIONS SUMMARY ── */}
      {activeTab === "promotions" && (
        <div style={cardStyle}>
          <h3 style={{ margin: 0, fontSize: 16, color: "#0f172a" }}>Promotions &amp; Campaign Value Summary</h3>
          <p style={{ margin: "4px 0 16px", fontSize: 12.5, color: "#64748b" }}>Rollup of all dispatched POSM units, destinations covered, and total spend (₦) per promotion.</p>
          {promoSummary.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>No campaign dispatches yet.</div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "#64748b", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                    <th style={{ padding: "10px 8px" }}>Promotion / Campaign</th>
                    <th style={{ padding: "10px 8px" }}>Dispatches</th>
                    <th style={{ padding: "10px 8px" }}>Units Deployed</th>
                    <th style={{ padding: "10px 8px" }}>Destinations</th>
                    <th style={{ padding: "10px 8px" }}>Materials Used</th>
                    <th style={{ padding: "10px 8px" }}>Total Campaign Value</th>
                    <th style={{ padding: "10px 8px" }}>Last Dispatch</th>
                  </tr>
                </thead>
                <tbody>
                  {promoSummary.map((p) => (
                    <tr key={p.promotion} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "11px 8px", fontWeight: 700, color: "#064e3b" }}>{p.promotion}</td>
                      <td style={{ padding: "11px 8px" }}>{p.dispatches}</td>
                      <td style={{ padding: "11px 8px", fontWeight: 700 }}>{p.totalUnits.toLocaleString()}</td>
                      <td style={{ padding: "11px 8px" }}>{p.destinations.size}</td>
                      <td style={{ padding: "11px 8px", fontSize: 12, color: "#475569" }}>{Array.from(p.items).slice(0, 3).join(", ")}{p.items.size > 3 ? ` +${p.items.size - 3}` : ""}</td>
                      <td style={{ padding: "11px 8px", fontWeight: 800, color: "#047857" }}>{formatPosmCurrency(p.totalValue)}</td>
                      <td style={{ padding: "11px 8px", color: "#64748b" }}>{p.lastDate.slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── MODALS ── */}
      {showAddItem && (
        <ModalShell title="Add POSM Material" onClose={() => setShowAddItem(false)}>
          <form onSubmit={handleAddItem} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={labelStyle}>SKU Code *<input value={newItem.sku} onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })} required style={inputStyle} placeholder="POSM-001" /></label>
              <label style={labelStyle}>Category<select value={newItem.category} onChange={(e) => setNewItem({ ...newItem, category: e.target.value })} style={inputStyle}>{POSM_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            </div>
            <label style={labelStyle}>Material Name *<input value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} required style={inputStyle} placeholder="e.g. Branded Display Stand" /></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              <label style={labelStyle}>Unit<select value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} style={inputStyle}>{POSM_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
              <label style={labelStyle}>Unit Cost (₦)<input type="number" min={0} step="0.01" value={newItem.unit_cost} onChange={(e) => setNewItem({ ...newItem, unit_cost: e.target.value })} style={inputStyle} placeholder="0" /></label>
              <label style={labelStyle}>Reorder Level<input type="number" min={0} value={newItem.reorder_level} onChange={(e) => setNewItem({ ...newItem, reorder_level: e.target.value })} style={inputStyle} /></label>
            </div>
            <label style={labelStyle}>Description<textarea value={newItem.description} onChange={(e) => setNewItem({ ...newItem, description: e.target.value })} rows={2} style={inputStyle} /></label>
            <ModalFooter submitting={submitting} submitLabel="Save Material" onCancel={() => setShowAddItem(false)} />
          </form>
        </ModalShell>
      )}

      {showReceive && (
        <ModalShell title="Receive POSM Stock" onClose={() => setShowReceive(false)}>
          <form onSubmit={handleReceive} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={labelStyle}>POSM Material *<select value={receiveForm.item_id} onChange={(e) => setReceiveForm({ ...receiveForm, item_id: e.target.value })} required style={inputStyle}><option value="">Select item...</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.sku})</option>)}</select></label>
            <label style={labelStyle}>Into Storage Location *<select value={receiveForm.location_id} onChange={(e) => setReceiveForm({ ...receiveForm, location_id: e.target.value })} required style={inputStyle}><option value="">Select storage...</option>{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={labelStyle}>Quantity *<input type="number" min={1} value={receiveForm.quantity} onChange={(e) => setReceiveForm({ ...receiveForm, quantity: e.target.value })} required style={inputStyle} /></label>
              <label style={labelStyle}>Unit Cost (₦, optional)<input type="number" min={0} step="0.01" value={receiveForm.unit_cost} onChange={(e) => setReceiveForm({ ...receiveForm, unit_cost: e.target.value })} style={inputStyle} placeholder="Keep current" /></label>
            </div>
            <label style={labelStyle}>Promotion (Optional)<input list="posm-promotions-list" value={receiveForm.promotion_name} onChange={(e) => setReceiveForm({ ...receiveForm, promotion_name: e.target.value })} style={inputStyle} /></label>
            <label style={labelStyle}>Notes<textarea value={receiveForm.notes} onChange={(e) => setReceiveForm({ ...receiveForm, notes: e.target.value })} rows={2} style={inputStyle} /></label>
            <ModalFooter submitting={submitting} submitLabel="Receive Stock" onCancel={() => setShowReceive(false)} />
          </form>
        </ModalShell>
      )}

      {showTransfer && (
        <ModalShell title="Transfer POSM Between Stores" onClose={() => setShowTransfer(false)}>
          <form onSubmit={handleTransfer} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={labelStyle}>POSM Material *<select value={transferForm.item_id} onChange={(e) => setTransferForm({ ...transferForm, item_id: e.target.value })} required style={inputStyle}><option value="">Select item...</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.sku})</option>)}</select></label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={labelStyle}>From *<select value={transferForm.from_location_id} onChange={(e) => setTransferForm({ ...transferForm, from_location_id: e.target.value })} required style={inputStyle}><option value="">Source...</option>{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
              <label style={labelStyle}>To *<select value={transferForm.to_location_id} onChange={(e) => setTransferForm({ ...transferForm, to_location_id: e.target.value })} required style={inputStyle}><option value="">Destination...</option>{activeLocations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            </div>
            {transferForm.item_id && transferForm.from_location_id && (
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#065f46" }}>
                Available at source: {getAvailableAt(transferForm.item_id, transferForm.from_location_id)}
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={labelStyle}>Quantity *<input type="number" min={1} value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })} required style={inputStyle} /></label>
              <label style={labelStyle}>Method<select value={transferForm.dispatch_method} onChange={(e) => setTransferForm({ ...transferForm, dispatch_method: e.target.value })} style={inputStyle}>{POSM_DISPATCH_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
            </div>
            <label style={labelStyle}>Waybill / Tracking<input value={transferForm.waybill_no} onChange={(e) => setTransferForm({ ...transferForm, waybill_no: e.target.value })} style={inputStyle} /></label>
            <label style={labelStyle}>Promotion (Optional)<input list="posm-promotions-list" value={transferForm.promotion_name} onChange={(e) => setTransferForm({ ...transferForm, promotion_name: e.target.value })} style={inputStyle} /></label>
            <ModalFooter submitting={submitting} submitLabel="Transfer Stock" onCancel={() => setShowTransfer(false)} />
          </form>
        </ModalShell>
      )}

      {emailMovement && (
        <ModalShell title={`Email Dispatch Notice — ${emailMovement.reference_no}`} onClose={() => setEmailMovement(null)}>
          <form onSubmit={handleSendHistoryEmail} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", fontSize: 12.5, color: "#334155" }}>
              <strong>{itemById.get(emailMovement.item_id)?.name || "Material"}</strong> • {emailMovement.quantity} {itemById.get(emailMovement.item_id)?.unit || ""} ({formatPosmCurrency(emailMovement.total_value)})<br />
              To: <strong>{emailMovement.to_label || "—"}</strong>{emailMovement.promotion_name ? ` • ${emailMovement.promotion_name}` : ""}
            </div>
            <label style={labelStyle}>
              Recipient Email *
              <input type="email" value={emailModalForm.to} onChange={(e) => setEmailModalForm({ ...emailModalForm, to: e.target.value })} required style={inputStyle} placeholder="recipient@company.com" />
            </label>
            <label style={labelStyle}>
              CC Email (Optional)
              <input type="email" value={emailModalForm.cc} onChange={(e) => setEmailModalForm({ ...emailModalForm, cc: e.target.value })} style={inputStyle} placeholder="manager@company.com" />
            </label>
            <label style={labelStyle}>
              Notes
              <textarea value={emailModalForm.notes} onChange={(e) => setEmailModalForm({ ...emailModalForm, notes: e.target.value })} rows={2} style={inputStyle} />
            </label>
            <ModalFooter submitting={sendingEmail} submitLabel="Send Email" onCancel={() => setEmailMovement(null)} />
          </form>
        </ModalShell>
      )}

      {showLocations && (
        <ModalShell title="POSM Storage Locations (Separate List)" onClose={() => setShowLocations(false)} width={640}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ maxHeight: 230, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 10 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ textAlign: "left", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                    <th style={{ padding: "8px" }}>Code / Name</th>
                    <th style={{ padding: "8px" }}>Type / Region</th>
                    <th style={{ padding: "8px" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {locations.map((loc) => (
                    <tr key={loc.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "8px" }}><strong>{loc.name}</strong> <span style={{ color: "#64748b" }}>({loc.code})</span></td>
                      <td style={{ padding: "8px" }}>{POSM_LOCATION_TYPE_LABELS[loc.location_type]} • {loc.region_name || "—"}</td>
                      <td style={{ padding: "8px" }}>
                        <button type="button" onClick={() => void handleToggleLocation(loc)} style={{ border: 0, borderRadius: 999, padding: "3px 9px", fontSize: 11, fontWeight: 700, cursor: "pointer", background: loc.is_active ? "#ecfdf5" : "#fef2f2", color: loc.is_active ? "#047857" : "#b91c1c" }}>
                          {loc.is_active ? "Active" : "Inactive"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddLocation} style={{ borderTop: "1px solid #e2e8f0", paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <strong style={{ fontSize: 13, color: "#0f172a" }}>Add New Storage Location</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
                <label style={labelStyle}>Code *<input value={locForm.code} onChange={(e) => setLocForm({ ...locForm, code: e.target.value })} required style={inputStyle} placeholder="POSM-KAN" /></label>
                <label style={labelStyle}>Location Name *<input value={locForm.name} onChange={(e) => setLocForm({ ...locForm, name: e.target.value })} required style={inputStyle} placeholder="Kano Promo Store" /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={labelStyle}>Type<select value={locForm.location_type} onChange={(e) => setLocForm({ ...locForm, location_type: e.target.value as PosmLocationType })} style={inputStyle}>{Object.entries(POSM_LOCATION_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label style={labelStyle}>Region<input value={locForm.region_name} onChange={(e) => setLocForm({ ...locForm, region_name: e.target.value })} style={inputStyle} placeholder="e.g. Kano - North" /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={labelStyle}>Contact Name<input value={locForm.contact_name} onChange={(e) => setLocForm({ ...locForm, contact_name: e.target.value })} style={inputStyle} /></label>
                <label style={labelStyle}>Contact Phone<input value={locForm.contact_phone} onChange={(e) => setLocForm({ ...locForm, contact_phone: e.target.value })} style={inputStyle} /></label>
              </div>
              <ModalFooter submitting={submitting} submitLabel="Add Location" onCancel={() => setShowLocations(false)} />
            </form>
          </div>
        </ModalShell>
      )}
    </div>
  );
}

function PaginationBar({ page, totalPages, totalItems, onPageChange }: { page: number; totalPages: number; totalItems: number; onPageChange: (p: number) => void }) {
  if (totalItems === 0) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, paddingTop: 12, borderTop: "1px solid #f1f5f9", fontSize: 12.5, color: "#64748b" }}>
      <span>Page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalItems} records)</span>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", cursor: page <= 1 ? "not-allowed" : "pointer", opacity: page <= 1 ? 0.5 : 1 }}>
          <ChevronLeft size={14} /> Prev
        </button>
        <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", cursor: page >= totalPages ? "not-allowed" : "pointer", opacity: page >= totalPages ? 0.5 : 1 }}>
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

function ModalShell({ title, onClose, width = 480, children }: { title: string; onClose: () => void; width?: number; children: React.ReactNode }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(15, 23, 42, 0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: width, maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 50px rgba(15,23,42,0.25)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "14px 18px", background: "linear-gradient(135deg, #064e3b 0%, #047857 100%)", color: "#fff", borderRadius: "14px 14px 0 0" }}>
          <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700 }}>{title}</h3>
          <button type="button" onClick={onClose} style={{ border: 0, background: "transparent", color: "#fff", cursor: "pointer" }}><X size={18} /></button>
        </div>
        <div style={{ padding: 18 }}>{children}</div>
      </div>
    </div>
  );
}

function ModalFooter({ submitting, submitLabel, onCancel }: { submitting: boolean; submitLabel: string; onCancel: () => void }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
      <button type="button" onClick={onCancel} disabled={submitting} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>Cancel</button>
      <button type="submit" disabled={submitting} style={{ padding: "8px 16px", borderRadius: 8, border: 0, background: "#047857", color: "#fff", fontWeight: 700, fontSize: 13, cursor: submitting ? "not-allowed" : "pointer" }}>
        {submitting ? "Saving..." : submitLabel}
      </button>
    </div>
  );
}
