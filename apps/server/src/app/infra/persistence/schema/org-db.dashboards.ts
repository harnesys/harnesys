export interface DashboardsTable {
  org_id: string;
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardWidgetsTable {
  org_id: string;
  id: string;
  dashboard_id: string;
  slot_json: string;
  doc_json: string;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardWidgetStateTable {
  org_id: string;
  widget_id: string;
  key: string;
  value_json: string;
  updated_at: string;
}
