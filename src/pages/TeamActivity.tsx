import { useEffect, useState, useMemo, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import {
  Activity,
  AlertCircle,
  Calendar,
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
import { getUserScope } from "../services/dataScopeService";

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
  const [loading, setLoading] = useState(true);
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

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Handle filter changes
  const handleFilterChange = (newFilters: Partial<TeamFilterOptions>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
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
        onRefresh={loadData}
        onResetFilters={hasCustomFilters ? handleResetFilters : undefined}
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

      {/* Detail Slideover Modal */}
      <ActivityDetailModal
        activity={selectedActivity}
        onClose={() => setSelectedActivity(null)}
      />
    </div>
  );
}
