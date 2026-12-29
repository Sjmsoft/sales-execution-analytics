import { useEffect, useState, useMemo, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import {
  Activity,
  AlertCircle,
  Calendar,
  Filter,
  Users,
  TrendingUp,
} from "lucide-react";
import "../team-activity.css";
import LogoLoader from "../components/brand/LogoLoader";
import { useMinimumLoading } from "../hooks/useMinimumLoading";

import {
  fetchTeamActivityData,
  exportActivitiesToCsv,
  exportDailyToCsv,
  exportTeamComparisonToCsv,
  exportSalesSummaryToCsv,
  type TeamFilterOptions,
  type TeamActivityMetrics,
  type ActivityItem,
  type DailyActivitySummary,
  type TeamMemberComparison,
  type SalesTargetSummary,
} from "../services/teamActivityService";
import { getUserScope, filterStaffByScope } from "../services/dataScopeService";
import { loadUserAccounts } from "../services/userManagementService";

import TeamActivityHeader from "../components/team-activity/TeamActivityHeader";
import TeamActivityKpiCards from "../components/team-activity/TeamActivityKpiCards";
import TabActivitySummary from "../components/team-activity/TabActivitySummary";
import TabDailyActivity from "../components/team-activity/TabDailyActivity";
import TabTeamComparison from "../components/team-activity/TabTeamComparison";
import TabSalesSummary from "../components/team-activity/TabSalesSummary";
import ActivityDetailModal from "../components/team-activity/ActivityDetailModal";

type ActiveTab = "activity" | "daily" | "comparison" | "sales";

export default function TeamActivity() {
  const { staff, role } = useAuth();
  const userScope = useMemo(() => getUserScope(staff, role), [staff, role]);

  const [activeTab, setActiveTab] = useState<ActiveTab>("activity");
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const visibleLoading = useMinimumLoading(loading, 600);

  const defaultFilters: TeamFilterOptions = {
    region: "All Regions",
    staffStatus: "Active Staff",
    memberId: "All Members",
    activityType: "All Types",
    dateRange: "30d",
  };

  // Filters State
  const [filters, setFilters] = useState<TeamFilterOptions>(defaultFilters);

  // Analytics Data State (Initialized to zero, loaded from Supabase)
  const [metrics, setMetrics] = useState<TeamActivityMetrics>({
    totalRevenue: 0,
    salesCount: 0,
    unitsMovedTotal: 0,
    bottlesCount: 0,
    casesCount: 0,
    attendanceRatePercent: 0,
    shiftsCompleted: 0,
    shiftsTotal: 0,
    visitsCount: 0,
    successfulVisitsCount: 0,
    visitSuccessRatePercent: 0,
    activeMembersCount: 0,
    totalMembersCount: 0,
    totalSalesCases: 0,
    totalTargetCases: 0,
    targetVarianceCases: 0,
    targetAttainmentPercent: 0,
    dateRangeLabel: "Last 30 Days",
  });

  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [dailySummaries, setDailySummaries] = useState<DailyActivitySummary[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberComparison[]>([]);
  const [salesSummaries, setSalesSummaries] = useState<SalesTargetSummary[]>([]);
  const [regions, setRegions] = useState<string[]>(["All Regions"]);
  const [staffNames, setStaffNames] = useState<string[]>(["All Members"]);

  // Detail Modal State
  const [selectedActivity, setSelectedActivity] = useState<ActivityItem | null>(null);

  // Load Data (with request sequence guard to prevent stale race conditions on rapid filter changes)
  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await fetchTeamActivityData(filters, userScope);
      setMetrics(data.metrics);
      setActivities(data.activities);
      setDailySummaries(data.dailySummaries);
      setTeamMembers(data.teamMembers);
      setSalesSummaries(data.salesSummaries);
      setRegions(data.regions);
      setStaffNames(data.staffNames);
    } catch (err) {
      console.error("Failed to load team activity:", err);
      setLoadError(
        err instanceof Error
          ? err.message
          : "Unable to load team activity data. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [filters, userScope]);

  // Load lightweight filter options (regions & member names) without fetching activity data
  useEffect(() => {
    let active = true;
    loadUserAccounts()
      .then((allUsers) => {
        if (!active) return;
        const scoped = filterStaffByScope(allUsers, userScope);
        const regSet = new Set<string>(["All Regions"]);
        const nameSet = new Set<string>(["All Members"]);
        scoped.forEach((u) => {
          if (u.name?.trim()) nameSet.add(u.name.trim());
          if (u.region?.trim()) {
            u.region.split(/[|,]/).forEach((r) => {
              const t = r.trim();
              if (t && !["all region", "all regions", "unassigned"].includes(t.toLowerCase())) {
                regSet.add(t);
              }
            });
          }
          if (Array.isArray(u.assigned_regions)) {
            u.assigned_regions.forEach((r) => {
              const t = String(r || "").trim();
              if (t && !["all region", "all regions", "unassigned"].includes(t.toLowerCase())) {
                regSet.add(t);
              }
            });
          }
        });
        setRegions(Array.from(regSet).sort((a, b) => (a === "All Regions" ? -1 : b === "All Regions" ? 1 : a.localeCompare(b))));
        setStaffNames(Array.from(nameSet).sort((a, b) => (a === "All Members" ? -1 : b === "All Members" ? 1 : a.localeCompare(b))));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userScope]);

  // Only fetch heavy activity data after the user selects a filter or clicks Load/Refresh
  useEffect(() => {
    if (!hasLoaded) return;
    void loadData();
  }, [hasLoaded, loadData]);

  // Handle filter changes — triggers data load on first selection
  const handleFilterChange = (newFilters: Partial<TeamFilterOptions>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
    setHasLoaded(true);
  };

  const hasCustomFilters =
    filters.region !== "All Regions" ||
    filters.staffStatus !== "Active Staff" ||
    filters.memberId !== "All Members" ||
    filters.activityType !== "All Types" ||
    filters.dateRange !== "30d";

  const handleResetFilters = () => {
    setFilters({
      region: "All Regions",
      staffStatus: "Active Staff",
      memberId: "All Members",
      activityType: "All Types",
      dateRange: "30d",
    });
    setHasLoaded(false);
  };

  // Export handling
  const handleExport = (format: "csv" | "excel" | "print") => {
    if (format === "print") {
      window.print();
      return;
    }

    if (activeTab === "activity") {
      exportActivitiesToCsv(activities);
    } else if (activeTab === "daily") {
      exportDailyToCsv(dailySummaries);
    } else if (activeTab === "comparison") {
      exportTeamComparisonToCsv(teamMembers);
    } else if (activeTab === "sales") {
      exportSalesSummaryToCsv(salesSummaries);
    }
  };

  return (
    <div className="team-activity-container">
      {/* 1. Header & Global Filters */}
      <TeamActivityHeader
        filters={filters}
        onFilterChange={handleFilterChange}
        regions={regions}
        staffNames={staffNames}
        activeMembersCount={metrics.activeMembersCount}
        dateRangeLabel={metrics.dateRangeLabel}
        onRefresh={() => {
          setHasLoaded(true);
          void loadData();
        }}
        onResetFilters={hasCustomFilters || hasLoaded ? handleResetFilters : undefined}
        loading={loading}
        onExport={handleExport}
      />

      {loadError && (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            padding: "12px 16px",
            borderRadius: "10px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: "13px",
            fontWeight: 500,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertCircle size={16} />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            style={{
              padding: "6px 12px",
              borderRadius: "6px",
              border: "1px solid #fca5a5",
              background: "#ffffff",
              color: "#991b1b",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!hasLoaded ? (
        <div
          style={{
            background: "#ffffff",
            border: "1px dashed #cbd5e1",
            borderRadius: 16,
            padding: "48px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
          }}
        >
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: "#ecfdf5",
              color: "#047857",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Filter size={24} />
          </div>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#0f172a" }}>
            Select filters to view team activity
          </h3>
          <p style={{ margin: 0, maxWidth: 460, fontSize: 13.5, color: "#64748b", lineHeight: 1.5 }}>
            Choose a region, team member, activity type, or date range above to load KPIs and activity logs.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
            <button
              type="button"
              onClick={() => handleFilterChange({ dateRange: "today" })}
              style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #cbd5e1", background: "#ffffff", color: "#334155", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleFilterChange({ dateRange: "7d" })}
              style={{ padding: "9px 16px", borderRadius: 9, border: "1px solid #cbd5e1", background: "#ffffff", color: "#334155", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => setHasLoaded(true)}
              style={{ padding: "9px 18px", borderRadius: 9, border: 0, background: "#047857", color: "#ffffff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}
            >
              Load Last 30 Days
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 2. Top 4 KPI Metric Cards (Only shown when not in sales target tab or always visible for high-level context) */}
          {activeTab !== "sales" && (
            <TeamActivityKpiCards metrics={metrics} loading={loading} />
          )}

          {/* 3. Navigation Tabs */}
          <div className="ta-tabs-nav">
            <button
              type="button"
              className={`ta-tab-btn ${activeTab === "activity" ? "active" : ""}`}
              onClick={() => setActiveTab("activity")}
            >
              <Activity size={15} />
              <span>Activity Summary</span>
            </button>

            <button
              type="button"
              className={`ta-tab-btn ${activeTab === "daily" ? "active" : ""}`}
              onClick={() => setActiveTab("daily")}
            >
              <Calendar size={15} />
              <span>Daily Activity</span>
            </button>

            <button
              type="button"
              className={`ta-tab-btn ${activeTab === "comparison" ? "active" : ""}`}
              onClick={() => setActiveTab("comparison")}
            >
              <Users size={15} />
              <span>Team Comparison</span>
            </button>

            <button
              type="button"
              className={`ta-tab-btn ${activeTab === "sales" ? "active" : ""}`}
              onClick={() => setActiveTab("sales")}
            >
              <TrendingUp size={15} />
              <span>Sales Summary</span>
            </button>
          </div>

          {/* 4. Tab Views Content */}
          {visibleLoading ? (
            <LogoLoader
              variant="section"
              message="Loading team activity"
              hint="Aggregating rep visits, check-ins, and daily schedules"
            />
          ) : (
            <>
              {activeTab === "activity" && (
                <TabActivitySummary
                  activities={activities}
                  onSelectActivity={(act) => setSelectedActivity(act)}
                />
              )}

              {activeTab === "daily" && (
                <TabDailyActivity dailySummaries={dailySummaries} />
              )}

              {activeTab === "comparison" && (
                <TabTeamComparison
                  teamMembers={teamMembers}
                  onSelectMember={(member) => {
                    handleFilterChange({ memberId: member.name });
                    setActiveTab("activity");
                  }}
                />
              )}

              {activeTab === "sales" && (
                <TabSalesSummary
                  salesSummaries={salesSummaries}
                  metrics={metrics}
                />
              )}
            </>
          )}
        </>
      )}

      {/* Detail Slideover Modal */}
      <ActivityDetailModal
        activity={selectedActivity}
        onClose={() => setSelectedActivity(null)}
      />
    </div>
  );
}
