-- 0004_add_catering_hub_support_meals.sql
-- Add dedicated columns for "Suất lưu mẫu tại HUB" and "Suất ăn team hỗ trợ"
-- to wms.daily_catering_reports.

ALTER TABLE wms.daily_catering_reports
  ADD COLUMN IF NOT EXISTS hub_sample_meals bigint DEFAULT 0,
  ADD COLUMN IF NOT EXISTS support_team_meals bigint DEFAULT 0;
