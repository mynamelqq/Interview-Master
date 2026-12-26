alter table public.visual_enhancement_jobs
  drop constraint visual_enhancement_jobs_scan_mode_check,
  add constraint visual_enhancement_jobs_scan_mode_check
    check (scan_mode in ('topic', 'library', 'mermaid', 'image', 'structure'));

alter table public.visual_topic_scans
  drop constraint visual_topic_scans_scan_mode_check,
  add constraint visual_topic_scans_scan_mode_check
    check (scan_mode in ('general', 'mermaid', 'structure'));
