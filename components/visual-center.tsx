"use client";

import { diagramPath } from "@/lib/diagram-path";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { getBrowserClient } from "@/lib/supabase";
import { advanceBatch, completedCount, readBatch, retryFailures, scanHistoryMode, type ScanBatch } from "@/lib/visual-scan-batch";
import { retryScanStore, scanStoreError } from "@/lib/visual-scan-store";
import { localStorageSafe } from "@/lib/browser-storage";
import type { AiModelGroup } from "@/lib/ai-model-groups";
import type { KnowledgePoint, Topic } from "@/lib/types";
import type { Visual } from "@/lib/visual-enhancement";
import { SvgDiagram } from "@/components/point-visuals";
import { visualSvg } from "@/lib/visual-svg";
import { topicVisualLimit, extractMermaid, isTopicOverview, topicApprovals } from "@/lib/visual-enhancement";
import { MarkdownContent } from "@/components/markdown-content";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { ModelGroupPicker, type ModelGroupDraft } from "@/components/model-group-picker";
import { orderedTopics, TopicPagePicker } from "@/components/topic-page-picker";

type VisualJob = { id: string; visual_id: string | null; scan_mode: string; status: string; scanned_topics: number; suggested_count: number; error_message: string | null; created_at: string };
type ScanMode = "topic" | BatchMode;
type BatchMode = ScanBatch["mode"];
type ScanRecord = { topic_id: string; scan_mode: ReturnType<typeof scanHistoryMode>; scanned_at: string; suggestion_count: number };
type ReviewTab = Visual["status"];
const db = getBrowserClient();
const batchKey = (user: string, mode: BatchMode) => `im:visual-scan:v1:${user}:${mode}`;
const batchModes = ["library", "mermaid", "structure"] as const;
const batchLabels = {
  library: "批量扫描",
  mermaid: "Mermaid 转 SVG",
  structure: "结构图评估",
};
class ScanPaused extends Error {}

export function VisualCenter() {
  const [access, setAccess] = useState<"loading" | "admin" | "denied">("loading");
  const [batches, setBatches] = useState<Partial<Record<BatchMode, ScanBatch | null>>>({});
  const [currentUserId, setCurrentUserId] = useState("");
  const [modelGroups, setModelGroups] = useState<AiModelGroup[]>([]);
  const [modelGroupsStatus, setModelGroupsStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [selectedModelGroupId, setSelectedModelGroupId] = useState("");
  const [imageModelGroups, setImageModelGroups] = useState<AiModelGroup[]>([]);
  const [imageModelGroupsStatus, setImageModelGroupsStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [selectedImageModelGroupId, setSelectedImageModelGroupId] = useState("");
  const [topics, setTopics] = useState<Pick<Topic, "id" | "title" | "created_at">[]>([]);
  const [topicId, setTopicId] = useState("");
  const [points, setPoints] = useState<Pick<KnowledgePoint, "id" | "title" | "content_md">[]>([]);
  const [visuals, setVisuals] = useState<Visual[]>([]);
  const [reviewTab, setReviewTab] = useState<ReviewTab>("pending");
  const [reviewPage, setReviewPage] = useState(0);
  const [reviewNotice, setReviewNotice] = useState("");
  const [jobs, setJobs] = useState<VisualJob[]>([]);
  const [scanRecords, setScanRecords] = useState<ScanRecord[]>([]);
  const [topicsWithVisuals, setTopicsWithVisuals] = useState<Set<string>>(new Set());
  const [scanHistoryReady, setScanHistoryReady] = useState(false);
  const [pickerMode, setPickerMode] = useState<BatchMode | null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<Set<string>>(new Set());
  const [topicSearch, setTopicSearch] = useState("");
  const [batchPage, setBatchPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [stopping, setStopping] = useState(false);
  const scanJobRef = useRef<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [manualPointId, setManualPointId] = useState("");
  const [manualPrompt, setManualPrompt] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const currentTopicRef = useRef(topicId);
  useEffect(() => { currentTopicRef.current = topicId; }, [topicId]);

  const loadTopics = useCallback(async () => {
    if (!db) return;
    const all: Pick<Topic, "id" | "title" | "created_at">[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error: loadError } = await db.from("topics").select("id,title,created_at").eq("status", "published").order("created_at", { ascending: false }).range(start, start + 499);
      if (loadError) throw loadError;
      all.push(...(data as Pick<Topic, "id" | "title" | "created_at">[] || []));
      if (!data || data.length < 500) break;
    }
    setTopics(all);
    const requested = new URLSearchParams(window.location.search).get("topic");
    setTopicId(current => current || (requested && all.some(topic => topic.id === requested) ? requested : all[0]?.id || ""));
  }, []);

  const loadJobs = useCallback(async () => {
    if (!db) return;
    const { data } = await db.from("visual_enhancement_jobs").select("id,visual_id,scan_mode,status,scanned_topics,suggested_count,error_message,created_at").order("created_at", { ascending: false }).limit(8);
    const rows = (data || []) as VisualJob[];
    const stale = rows.filter(job => job.scan_mode === "image" && job.status === "running" && Date.now() - new Date(job.created_at).getTime() > 6 * 60 * 1000);
    for (const job of stale) {
      const message = "图片生成任务超时，请重试";
      await db.from("visual_enhancement_jobs").update({ status: "failed", error_message: message, updated_at: new Date().toISOString() }).eq("id", job.id).eq("status", "running");
      if (job.visual_id) await db.from("knowledge_point_visuals").update({ generation_status: "failed", generation_error: message, updated_at: new Date().toISOString() }).eq("id", job.visual_id).eq("generation_status", "running");
      job.status = "failed";
      job.error_message = message;
    }
    setJobs(rows);
  }, []);

  const loadScanHistory = useCallback(async () => {
    if (!db) return;
    const records: ScanRecord[] = [];
    const visualTopicIds = new Set<string>();
    for (let start = 0; ; start += 500) {
      const { data, error: loadError } = await db.from("visual_topic_scans").select("topic_id,scan_mode,scanned_at,suggestion_count").order("topic_id").order("scan_mode").range(start, start + 499);
      if (loadError) throw loadError;
      records.push(...(data || []) as ScanRecord[]);
      if (!data || data.length < 500) break;
    }
    for (let start = 0; ; start += 500) {
      const { data, error: loadError } = await db.from("knowledge_point_visuals").select("id,topic_id").order("id").range(start, start + 499);
      if (loadError) throw loadError;
      for (const visual of data || []) visualTopicIds.add(visual.topic_id);
      if (!data || data.length < 500) break;
    }
    setScanRecords(records);
    setTopicsWithVisuals(visualTopicIds);
    setScanHistoryReady(true);
  }, []);

  const loadTopic = useCallback(async (id: string) => {
    if (!db || !id) { setPoints([]); setVisuals([]); return; }
    setLoading(true);
    try {
      const { data: pointRows, error: pointError } = await db.from("knowledge_points").select("id,title,content_md").eq("topic_id", id).not("parent_id", "is", null).order("sort_order");
      if (currentTopicRef.current !== id) return;
      if (pointError) throw pointError;
      const loadedPoints = pointRows || [];
      setPoints(loadedPoints);
      setManualPointId(current => loadedPoints.some(point => point.id === current) ? current : loadedPoints[0]?.id || "");
      const { data: visualRows, error: visualError } = await db.from("knowledge_point_visuals").select("*").eq("topic_id", id).order("sort_order");
      if (currentTopicRef.current !== id) return;
      if (visualError) throw visualError;
      const next = (visualRows || []) as Visual[];
      setVisuals(next);
      setDrafts(Object.fromEntries(next.map(visual => [visual.id, visual.source_content])));
    } catch (caught) { if (currentTopicRef.current === id) setError(caught instanceof Error ? caught.message : "读取专题失败"); }
    finally { if (currentTopicRef.current === id) setLoading(false); }
  }, []);

  const refreshVisuals = useCallback(async (id: string) => {
    if (!db || !id) return;
    const { data, error: refreshError } = await db.from("knowledge_point_visuals").select("*").eq("topic_id", id).order("sort_order");
    if (refreshError || currentTopicRef.current !== id) return;
    const next = (data || []) as Visual[];
    setVisuals(next);
    setDrafts(current => {
      const updated = { ...current };
      for (const visual of next) if (!(visual.id in updated)) updated[visual.id] = visual.source_content;
      return updated;
    });
  }, []);

  const loadModelGroups = useCallback(async (userId: string) => {
    if (!db) return;
    const { data } = await db.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setModelGroupsStatus("error");
      setImageModelGroupsStatus("error");
      setError("登录已过期，请重新登录");
      return;
    }
    const fetchKind = async (kind: "chat" | "image") => {
      const response = await fetch(`/api/ai-model-groups?kind=${kind}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      const result: { groups?: AiModelGroup[]; error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || (kind === "image" ? "加载视觉模型分组失败" : "加载模型分组失败"));
      return result.groups || [];
    };
    await Promise.all([
      fetchKind("chat").then(groups => {
        const saved = localStorageSafe.getItem(`im:model-group:${userId}`);
        setModelGroups(groups);
        setSelectedModelGroupId(groups.find(group => group.id === saved)?.id || groups[0]?.id || "");
        setModelGroupsStatus("loaded");
      }).catch(caught => {
        setModelGroupsStatus("error");
        setError(caught instanceof Error ? caught.message : "加载模型分组失败");
      }),
      fetchKind("image").then(groups => {
        const saved = localStorageSafe.getItem(`im:visual-model-group:${userId}`);
        setImageModelGroups(groups);
        setSelectedImageModelGroupId(groups.find(group => group.id === saved)?.id || groups[0]?.id || "");
        setImageModelGroupsStatus("loaded");
      }).catch(caught => {
        setImageModelGroupsStatus("error");
        setError(caught instanceof Error ? caught.message : "加载视觉模型分组失败");
      }),
    ]);
  }, []);

  useEffect(() => {
    if (!db) { queueMicrotask(() => setAccess("denied")); return; }
    let active = true;
    void (async () => {
      const { data: auth } = await db.auth.getUser();
      if (!auth.user || !active) { if (active) setAccess("denied"); return; }
      const { data: profile } = await db.from("profiles").select("is_admin").eq("id", auth.user.id).single();
      if (!active) return;
      setAccess(profile?.is_admin ? "admin" : "denied");
      if (profile?.is_admin) {
        const user = auth.user.id;
        setCurrentUserId(user);
        setBatches(Object.fromEntries(batchModes.map(mode => [mode, readBatch(localStorageSafe.getItem(batchKey(user, mode)), mode)])));
        await Promise.all([
          Promise.all([loadTopics(), loadJobs(), loadScanHistory()]).catch(caught => setError(caught instanceof Error ? caught.message : "加载失败")),
          loadModelGroups(auth.user.id),
        ]);
      }
    })();
    return () => { active = false; };
  }, [loadTopics, loadJobs, loadScanHistory, loadModelGroups]);

  useEffect(() => { queueMicrotask(() => { void loadTopic(topicId); }); }, [topicId, loadTopic]);

  const polling = useRef(false);
  const runningHere = visuals.some(visual => visual.generation_status === "running");
  const hasRunningJobs = runningHere || (busy === "topic" || batchModes.some(mode => mode === busy))
    || jobs.some(job => job.scan_mode === "image" && job.status === "running");
  useEffect(() => {
    if (access !== "admin" || !hasRunningJobs) return;
    const timer = window.setInterval(() => {
      if (polling.current || document.hidden || !navigator.onLine) return;
      polling.current = true;
      void Promise.all([runningHere && refreshVisuals(topicId), loadJobs()]).finally(() => { polling.current = false; });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [access, hasRunningJobs, runningHere, topicId, refreshVisuals, loadJobs]);

  const navigationTopics = useMemo(() => orderedTopics(topics), [topics]);
  const topicIndex = navigationTopics.findIndex(topic => topic.id === topicId);
  const selected = navigationTopics[topicIndex];
  const previousTopic = navigationTopics[topicIndex - 1];
  const nextTopic = topicIndex >= 0 ? navigationTopics[topicIndex + 1] : undefined;

  function switchTopic(id: string) {
    if (busy || id === topicId) return;
    currentTopicRef.current = id;
    setTopicId(id);
    setReviewPage(0);
    setPoints([]);
    setVisuals([]);
    setManualPrompt("");
    setProgress("");
    setReviewNotice("");
    setError("");
  }
  const occupied = useMemo(() => new Set(visuals.map(visual => visual.knowledge_point_id)), [visuals]);
  const mermaidCount = useMemo(() => points.filter(point => extractMermaid(point.content_md || "").length).length, [points]);
  const approvedCount = useMemo(() => visuals.filter(visual => visual.status === "approved").length, [visuals]);
  const pendingCount = useMemo(() => visuals.filter(visual => visual.status === "pending").length, [visuals]);
  const approvals = useMemo(() => topicApprovals(topicId, visuals, new Set(points.map(point => point.id)), drafts), [topicId, visuals, points, drafts]);
  const rejectedCount = useMemo(() => visuals.filter(visual => visual.status === "rejected").length, [visuals]);
  const shownVisuals = useMemo(() => visuals.filter(visual => visual.status === reviewTab), [visuals, reviewTab]);
  const reviewPageCount = Math.max(1, Math.ceil(shownVisuals.length / 10));
  const currentReviewPage = Math.min(reviewPage, reviewPageCount - 1);
  const pagedVisuals = shownVisuals.slice(currentReviewPage * 10, (currentReviewPage + 1) * 10);
  const scannedTopicIds = useMemo(() => new Set(scanRecords.filter(record => record.scan_mode === scanHistoryMode(pickerMode)).map(record => record.topic_id)), [scanRecords, pickerMode]);
  const visibleTopicChoices = useMemo(() => topics.filter(topic => topic.title.toLowerCase().includes(topicSearch.trim().toLowerCase())), [topics, topicSearch]);
  const batchPageCount = Math.max(1, Math.ceil(visibleTopicChoices.length / 12));
  const currentBatchPage = Math.min(batchPage, batchPageCount - 1);
  const pagedTopicChoices = visibleTopicChoices.slice(currentBatchPage * 12, (currentBatchPage + 1) * 12);

  const pageSelected = pagedTopicChoices.filter(topic => selectedTopicIds.has(topic.id)).length;

  function selectRows(rows: { id: string }[], checked: boolean) {
    setSelectedTopicIds(current => {
      const next = new Set(current);
      for (const { id } of rows) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  const canScan = modelGroupsStatus === "loaded" && !!selectedModelGroupId;
  const canGenerateImage = imageModelGroupsStatus === "loaded" && !!selectedImageModelGroupId;

  function selectModelGroup(id: string) {
    setSelectedModelGroupId(id);
    if (currentUserId) localStorageSafe.setItem(`im:model-group:${currentUserId}`, id);
  }

  function selectImageModelGroup(id: string) {
    setSelectedImageModelGroupId(id);
    if (currentUserId) localStorageSafe.setItem(`im:visual-model-group:${currentUserId}`, id);
  }

  async function saveModelGroupByKind(kind: "chat" | "image", draft: ModelGroupDraft): Promise<{ group?: AiModelGroup; error?: string }> {
    if (!db) return { error: "请先登录" };
    try {
      const { data } = await db.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { error: "登录已过期，请重新登录" };
      const response = await fetch("/api/ai-model-groups", { method: draft.id ? "PATCH" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ ...draft, kind }) });
      const result: { group?: AiModelGroup; error?: string } = await response.json();
      if (!response.ok || !result.group) return { error: result.error || (kind === "image" ? "保存视觉模型分组失败" : "保存模型分组失败") };
      const group = result.group;
      const update = kind === "image" ? setImageModelGroups : setModelGroups;
      update(current => draft.id ? current.map(item => item.id === group.id ? group : item) : [...current, group]);
      return { group };
    } catch { return { error: "网络请求失败，请重试" }; }
  }

  function openScanPicker(mode: BatchMode) {
    setSelectedTopicIds(new Set(mode === "structure" && topicId ? [topicId] : []));
    setTopicSearch("");
    setBatchPage(0);
    setPickerMode(mode);
    setProgress("");
  }

  async function api(path: string, body: object, signal?: AbortSignal) {
    if (!db) throw new Error("Supabase 尚未配置");
    const { data, error: authError } = await db.auth.getSession();
    if (authError || !data.session) throw new ScanPaused("请先重新登录");
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify(body), signal });
    const result = await response.json();
    if ([401, 403, 409].includes(response.status)) throw new ScanPaused(result.error || "请检查登录和任务状态");
    if (!response.ok) throw new Error(result.error || "操作失败");
    return result;
  }

  function saveBatch(mode: BatchMode, batch: ScanBatch | null) {
    const key = batchKey(currentUserId, mode);
    const value = batch && JSON.stringify(batch);
    if (value) localStorageSafe.setItem(key, value);
    else localStorageSafe.removeItem(key);
    if (localStorageSafe.getItem(key) !== value) throw new Error("无法保存断点，请检查浏览器存储空间和权限");
    setBatches(prev => ({ ...prev, [mode]: batch }));
  }

  async function withBatchLock(mode: BatchMode, action: () => Promise<void>) {
    if (!navigator.locks) return action();
    await navigator.locks.request(batchKey(currentUserId, mode), { ifAvailable: true }, async lock => {
      if (!lock) { setError("另一个页面正在扫描，请勿重复操作"); return; }
      await action();
    });
  }

  async function discardBatch(batch: ScanBatch) {
    if (!db || !window.confirm("放弃本批次的续扫进度？已生成的建议会保留。")) return;
    const client = db;
    await withBatchLock(batch.mode, async () => {
      setBusy("discard");
      try {
        const key = batchKey(currentUserId, batch.mode);
        if (localStorageSafe.getItem(key) !== JSON.stringify(batch)) throw new Error("进度已变化，请刷新页面");
        const { error } = await client.from("visual_enhancement_jobs").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", batch.jobId).eq("status", "running");
        if (error) throw new Error(error.message);
        saveBatch(batch.mode, null);
        setProgress("");
        await loadJobs();
      } catch (caught) { setError(caught instanceof Error ? caught.message : "放弃进度失败"); }
      finally { setBusy(""); }
    });
  }

  async function scan(mode: ScanMode, selectedIds?: string[], resume?: ScanBatch) {
    if (mode === "topic") return runScan(mode);
    await withBatchLock(mode, () => runScan(mode, selectedIds, resume));
  }

  async function runScan(mode: ScanMode, selectedIds?: string[], resume?: ScanBatch) {
    if (!db || !topicId || busy) return;
    if (!canScan) { setError("请先选择或新增模型分组"); return; }
    if (mode !== "topic" && !resume && !selectedIds?.length) { setError("请至少选择一个专题"); return; }
    setError(""); setBusy(mode);
    setPickerMode(null);
    stopRequestedRef.current = false;
    const controller = new AbortController();
    scanAbortRef.current = controller;
    let jobId: string | undefined;
    try {
      if (mode === "topic") {
        setProgress("正在扫描当前专题…");
        await api("/api/visuals/scan", { topicId, mode, groupId: selectedModelGroupId }, controller.signal);
        setProgress("扫描完成：1 个专题");
      } else {
        const { data: auth } = await db.auth.getUser();
        if (!auth.user || auth.user.id !== currentUserId) throw new Error("请先重新登录");
        const raw = localStorageSafe.getItem(batchKey(currentUserId, mode));
        const stored = readBatch(raw, mode);
        if (JSON.stringify(stored) !== JSON.stringify(resume ?? null)) {
          setBatches(prev => ({ ...prev, [mode]: stored }));
          throw new Error("扫描进度已变化，请按最新进度操作");
        }
        const jobsTable = db.from("visual_enhancement_jobs");
        const query = resume
          ? jobsTable.update({ status: "running", error_message: null, updated_at: new Date().toISOString() })
            .eq("id", resume.jobId).eq("user_id", currentUserId).eq("scan_mode", mode).in("status", ["running", "cancelled", "failed"])
          : jobsTable.insert({ user_id: currentUserId, scan_mode: mode, status: "running" });
        const { data: job, error: jobError } = await query.select("id").single();
        if (jobError || !job) throw new Error(jobError?.message || "无法启动批量任务");
        jobId = job.id;
        scanJobRef.current = job.id;
        const history = new Map(scanRecords.filter(r => r.scan_mode === scanHistoryMode(mode)).map(r => [r.topic_id, r.scanned_at]));
        const queue = (selectedIds || []).map(id => ({ id, previousScan: history.get(id) ?? null }));
        let batch: ScanBatch = resume ? retryFailures(resume) : { mode, jobId: job.id, total: queue.length, phase: "scan", queue, failures: [] };
        saveBatch(mode, batch);
        if (stopRequestedRef.current) await api("/api/visuals/cancel", { jobId });
        const structureNotes: string[] = [];
        while (batch.queue.length && !stopRequestedRef.current) {
          if (!navigator.onLine) throw new ScanPaused("网络已断开，联网后可继续扫描");
          const { id, previousScan } = batch.queue[0];
          const label = batch.phase === "retry" ? "集中重试" : batchLabels[mode];
          setProgress(`${label} · 已完成 ${completedCount(batch)} / ${batch.total} · 本轮失败 ${batch.failures.length} · 当前：${topics.find(t => t.id === id)?.title || id}`);
          let reason: string | undefined;
          try {
            const result = await api("/api/visuals/scan", { topicId: id, mode, jobId, previousScan, force: !!previousScan, groupId: selectedModelGroupId }, controller.signal);
            if (result.cancelled) { stopRequestedRef.current = true; break; }
            if (mode === "structure" && result.reason) {
              structureNotes.push(`《${topics.find(topic => topic.id === id)?.title || id}》${result.reason}`);
            }
          } catch (caught) {
            if (stopRequestedRef.current || controller.signal.aborted) break;
            if (caught instanceof ScanPaused || !navigator.onLine) throw caught;
            reason = caught instanceof Error ? caught.message : "专题扫描失败";
          }
          batch = advanceBatch(batch, reason);
          saveBatch(mode, batch);
        }
        if (stopRequestedRef.current) {
          setProgress(`扫描已停止，已完成 ${completedCount(batch)} / ${batch.total}，可继续扫描`);
        } else {
          const failed = batch.failures.length;
          const summary = failed ? `重试后仍有 ${failed} 个专题失败，可单独重试` : null;
          const finished = await retryScanStore(() => db.from("visual_enhancement_jobs").update({
            status: failed ? "failed" : "completed", error_message: summary, scanned_topics: completedCount(batch), updated_at: new Date().toISOString(),
          }).eq("id", job.id).eq("status", "running"));
          if (finished.error) throw scanStoreError("更新批量扫描状态", finished);
          if (!failed) saveBatch(mode, null);
          setProgress([`扫描完成 ${completedCount(batch)} / ${batch.total}${summary ? "，" + summary : ""}`, ...structureNotes].join("；"));
        }
      }
      await Promise.all([loadTopic(topicId), loadJobs(), loadScanHistory()]);
    } catch (caught) {
      setPickerMode(null);
      if (stopRequestedRef.current) {
        setProgress("已停止：已完成的建议保留，正在分析的专题不会继续入库");
        await Promise.all([loadTopic(topicId), loadJobs(), loadScanHistory()]);
      } else {
        setError(caught instanceof Error ? caught.message : "扫描失败");
        setProgress("");
        if (jobId) await db.from("visual_enhancement_jobs").update({ status: "failed", error_message: caught instanceof Error ? caught.message.slice(0, 500) : "扫描失败", updated_at: new Date().toISOString() }).eq("id", jobId).eq("status", "running");
        await Promise.allSettled([refreshVisuals(topicId), loadJobs(), loadScanHistory()]);
      }
    } finally { scanJobRef.current = null; scanAbortRef.current = null; stopRequestedRef.current = false; setStopping(false); setBusy(""); }
  }

  async function stopScan() {
    if (!scanAbortRef.current || stopRequestedRef.current) return;
    stopRequestedRef.current = true;
    setStopping(true);
    setProgress("正在停止扫描…");
    const jobId = scanJobRef.current;
    if (!jobId) return;
    try {
      await api("/api/visuals/cancel", { jobId });
      scanAbortRef.current.abort();
      await loadJobs();
    } catch (caught) {
      stopRequestedRef.current = false;
      setStopping(false);
      setError(caught instanceof Error ? caught.message : "停止扫描失败");
    }
  }

  async function stopExistingJob(jobId: string) {
    if (scanJobRef.current === jobId) { await stopScan(); return; }
    if (busy) return;
    setBusy(`cancel:${jobId}`); setError("");
    try {
      await api("/api/visuals/cancel", { jobId });
      setProgress("已停止此前的批量扫描任务；已完成的建议保留");
      await loadJobs();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "停止任务失败"); }
    finally { setBusy(""); }
  }

  async function createImage() {
    if (!db || !manualPointId || !manualPrompt.trim() || busy) return;
    if (!canGenerateImage) { setError("请先选择或新增视觉模型分组"); return; }
    setError(""); setBusy("create");
    try {
      const pointTitle = points.find(point => point.id === manualPointId)?.title || "知识图解";
      const { data, error: saveError } = await db.from("knowledge_point_visuals").insert({ topic_id: topicId, knowledge_point_id: manualPointId, point_title: pointTitle, visual_type: "image", title: pointTitle, source_content: manualPrompt.trim(), caption: "手绘讲解图", rationale: "人工添加", status: "pending" }).select("*").single();
      if (saveError || !data) throw saveError || new Error("保存图片建议失败");
      await api("/api/visuals/generate", { visualId: data.id, groupId: selectedImageModelGroupId });
      setManualPrompt("");
      setVisuals(current => [...current, { ...(data as Visual), generation_status: "running" }]);
      setDrafts(current => ({ ...current, [data.id]: data.source_content }));
      setReviewTab("pending");
      setReviewNotice("图片任务已提交；生成完成后会自动通过审核并显示在阅读页。");
      void loadJobs();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "提交生成任务失败"); void refreshVisuals(topicId); void loadJobs(); }
    finally { setBusy(""); }
  }

  async function generate(visual: Visual) {
    if (busy) return;
    if (!canGenerateImage) { setError("请先选择或新增视觉模型分组"); return; }
    setError(""); setBusy(visual.id);
    try {
      await api("/api/visuals/generate", { visualId: visual.id, prompt: drafts[visual.id], groupId: selectedImageModelGroupId });
      setVisuals(current => current.map(item => item.id === visual.id ? { ...item, generation_status: "running", generation_error: null } : item));
      setReviewNotice("图片任务已提交；生成完成后会自动通过审核。");
      void loadJobs();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "提交生成任务失败"); void refreshVisuals(topicId); void loadJobs(); }
    finally { setBusy(""); }
  }

  async function approveTopic() {
    const client = db;
    if (!client || busy || loading || !selected || !approvals.length) return;
    setBusy("approve-topic");
    setError("");
    setReviewNotice("");
    const approved = new Map<string, string>();
    try {
      for (let start = 0; start < approvals.length; start += 5) {
        const results = await Promise.allSettled(approvals.slice(start, start + 5).map(async item => {
          const update = { status: "approved", updated_at: new Date().toISOString() };
          const { data, error } = await client.from("knowledge_point_visuals")
            .update(item.source === item.original ? update : { ...update, source_content: item.source })
            .eq("topic_id", topicId).eq("id", item.id).eq("knowledge_point_id", item.pointId)
            .eq("status", "pending").in("visual_type", ["svg", "mermaid", "table"]).in("generation_status", ["idle", "completed"])
            .select("id,source_content").maybeSingle();
          if (error) throw error;
          if (data) approved.set(data.id, data.source_content);
        }));
        if (results.some(result => result.status === "rejected")) break;
      }
      setVisuals(current => current.map(item => approved.has(item.id)
        ? { ...item, status: "approved", source_content: approved.get(item.id)! } : item));
      setReviewNotice(`「${selected.title}」已通过 ${approved.size} 项，阅读页可见。`);
      if (approved.size !== approvals.length) {
        setError(`有 ${approvals.length - approved.size} 项未通过本次审批，请核对待审核列表后重试。`);
      }
      await refreshVisuals(topicId);
    } finally {
      setBusy("");
    }
  }

  async function save(visual: Visual, action: "save" | "approve" | "reject" | "restore") {
    if (!db || busy) return;
    if (action === "approve" && visual.visual_type === "image" && !visual.storage_path) { setError("请先生成图片，再审核通过"); return; }
    setError(""); setBusy(visual.id);
    try {
      const source = drafts[visual.id]?.trim() ?? visual.source_content;
      if (action === "approve" && !source) throw new Error("图示内容不能为空");
      if (visual.visual_type === "svg" && (action === "save" || action === "approve") && !visualSvg(source)) {
        throw new Error("请先修正 SVG 源码再保存或审核");
      }
      const status: ReviewTab = action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "restore" ? "pending" : visual.status;
      const { error: saveError } = await db.from("knowledge_point_visuals").update({ source_content: source, status, updated_at: new Date().toISOString() }).eq("id", visual.id);
      if (saveError) throw saveError;
      setVisuals(current => current.map(item => item.id === visual.id ? { ...item, source_content: source, status } : item));
      setReviewNotice(action === "approve" ? `「${visual.title}」已通过审核` : action === "reject" ? `「${visual.title}」已移到未通过` : action === "restore" ? `「${visual.title}」已移回待审核` : "修改已保存");
      if (action === "approve" && visual.visual_type === "image") {
        const { data: imageJob } = await db.from("visual_enhancement_jobs").select("id").eq("visual_id", visual.id).eq("status", "completed").order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (imageJob) await db.from("visual_enhancement_jobs").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", imageJob.id);
      }
      if (action === "approve" && visual.visual_type === "image") await loadJobs();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "保存失败"); }
    finally { setBusy(""); }
  }

  async function remove(visual: Visual) {
    if (!db || busy) return;
    if (!window.confirm(`删除图示「${visual.title}」？`)) return;
    setBusy(visual.id); setError("");
    try {
      const { error: deleteError } = await db.from("knowledge_point_visuals").delete().eq("id", visual.id);
      if (deleteError) throw deleteError;
      if (visual.storage_path) await db.storage.from("knowledge-visuals").remove([visual.storage_path]);
      setVisuals(current => current.filter(item => item.id !== visual.id));
      setReviewNotice(`「${visual.title}」已删除`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "删除失败"); }
    finally { setBusy(""); }
  }

  async function reattach(visual: Visual, pointId: string) {
    if (!db || busy || !pointId) return;
    setBusy(visual.id); setError("");
    try {
      const { error: updateError } = await db.from("knowledge_point_visuals").update({ knowledge_point_id: pointId, point_title: points.find(point => point.id === pointId)?.title || visual.point_title, updated_at: new Date().toISOString() }).eq("id", visual.id);
      if (updateError) throw updateError;
      setVisuals(current => current.map(item => item.id === visual.id ? { ...item, knowledge_point_id: pointId, point_title: points.find(point => point.id === pointId)?.title || visual.point_title } : item));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "重新关联失败"); }
    finally { setBusy(""); }
  }

  if (access === "loading") return <main className="visual-center visual-state">正在验证访问权限…</main>;
  if (access === "denied") return <main className="visual-center visual-state"><h1>视觉增强中心</h1><p>请以管理员身份登录后使用。</p><Link href="/workspace">返回学习首页</Link></main>;
  return <main className="visual-center">
    <header className="visual-header"><Link href="/workspace" className="visual-back">← 返回工作空间</Link><div><p>内容工作区</p><h1>视觉增强中心</h1><span>扫描建议后审核图表；图片生成成功后自动发布。</span></div></header>
    <div className="visual-toolbar">
      <span className="visual-topic-label">当前专题</span>
      <TopicPagePicker topics={topics} value={topicId} disabled={!!busy} onChange={switchTopic} />
      <nav className="visual-topic-nav" aria-label="切换专题">
        <button type="button" disabled={!!busy || !previousTopic} title={previousTopic?.title} onClick={() => previousTopic && switchTopic(previousTopic.id)}>上一个专题</button>
        <span>{topicIndex + 1} / {topics.length}</span>
        <button type="button" disabled={!!busy || !nextTopic} title={nextTopic?.title} onClick={() => nextTopic && switchTopic(nextTopic.id)}>下一个专题</button>
      </nav>
      {selected && <Link href={`/knowledge/${selected.id}`}>查看专题</Link>}
    </div>
    {error && <div className="visual-error" role="alert">{error}<button onClick={() => setError("")}>关闭</button></div>}
    {selected ? <>
      <section className="visual-overview" aria-label="专题视觉概况"><div><h2>{selected.title}</h2><p>图示和知识正文分开保存，审核通过后才会出现在阅读页。</p></div><dl><div><dt>知识点</dt><dd>{points.length}</dd></div><div><dt>已有 Mermaid</dt><dd>{mermaidCount}</dd></div><div><dt>待审核</dt><dd>{pendingCount}</dd></div><div><dt>已通过</dt><dd>{approvedCount}</dd></div><div><dt>未通过</dt><dd>{rejectedCount}</dd></div></dl></section>
      <section className="visual-actions" aria-label="扫描操作">
        <div><h2>扫描视觉需求</h2><p>先评估专题总览，再筛选章节难点。每次最多 {topicVisualLimit} 条建议，图示类型按内容需要选择。</p></div>
        <ModelGroupPicker groups={modelGroups} selectedId={selectedModelGroupId} status={modelGroupsStatus} description="扫描视觉需求使用所选模型配置（与 AI 生成中心共用分组）" disabled={!!busy} onSelect={selectModelGroup} onSave={draft => saveModelGroupByKind("chat", draft)} />
        <div className="visual-action-buttons">
          <button disabled={!!busy || !canScan} onClick={() => void scan("topic")}>扫描当前专题</button>
          <button disabled={!!busy || !!batches.library || !scanHistoryReady || !canScan} onClick={() => openScanPicker("library")}>选择专题批量扫描</button>
          <button disabled={!!busy || !!batches.mermaid || !scanHistoryReady || !canScan} onClick={() => openScanPicker("mermaid")}>评估 Mermaid 并转为 SVG</button>
          <button disabled={!!busy || !!batches.structure || !scanHistoryReady || !canScan} onClick={() => openScanPicker("structure")}>评估生成结构图</button>
          {batchModes.some(mode => mode === busy) && <button className="visual-stop" disabled={stopping} onClick={() => void stopScan()}>{stopping ? "正在停止…" : "停止扫描"}</button>}
        </div>
        {batchModes.map(mode => {
          const batch = batches[mode];
          if (!batch || busy === mode) return null;
          return <div className="visual-scan-picker" key={mode} style={{ overflowWrap: "anywhere" }}>
            <h3>{batchLabels[mode]} · 已完成 {completedCount(batch)} / {batch.total}</h3>
            <p>进度已保存在本浏览器。使用当前模型分组继续，已完成的专题会跳过。</p>
            {!!batch.failures.length && <details><summary>{batch.failures.length} 个专题失败，查看原因</summary>
              {batch.failures.map(item => <p key={item.id}>{topics.find(t => t.id === item.id)?.title || item.id} · {item.reason}</p>)}
            </details>}
            <div className="visual-action-buttons">
              <button disabled={!!busy || !canScan || !topicId} onClick={() => void scan(mode, undefined, batch)}>{batch.queue.length ? (batch.phase === "retry" ? "继续重试" : "继续扫描") : batch.failures.length ? "仅重试失败专题" : "同步完成状态"}</button>
              <button disabled={!!busy} onClick={() => void discardBatch(batch)}>放弃进度</button>
            </div>
          </div>;
        })}
        {pickerMode && <div className="visual-scan-picker">
          <div className="visual-picker-heading">
            <h3>{pickerMode === "structure" ? "选择要评估结构图的专题" : pickerMode === "library" ? "选择要扫描的专题" : "选择要将正文 Mermaid 转为 SVG 的专题"}</h3>
            <span>已选 {selectedTopicIds.size} / {topics.length}</span>
          </div>
          {pickerMode === "structure" && <p>仅评估专题整体。模型判断需要时生成 SVG 结构图，提交审核。</p>}
          <p>全选本页会包含已扫描或已有图示的专题。翻页和搜索会保留已选项。</p>
          <input type="search" aria-label="搜索专题" placeholder="搜索专题名称" value={topicSearch} onChange={event => { setTopicSearch(event.target.value); setBatchPage(0); }} />
          <div className="visual-picker-controls">
            <label>
              <input type="checkbox" disabled={!pagedTopicChoices.length}
                checked={pageSelected > 0 && pageSelected === pagedTopicChoices.length}
                ref={input => { if (input) input.indeterminate = pageSelected > 0 && pageSelected < pagedTopicChoices.length; }}
                onChange={event => selectRows(pagedTopicChoices, event.target.checked)} />
              全选本页（{pageSelected}/{pagedTopicChoices.length}）
            </label>
            <button type="button" onClick={() => setSelectedTopicIds(new Set(topics.filter(topic => !scannedTopicIds.has(topic.id) && (pickerMode !== "library" || !topicsWithVisuals.has(topic.id))).map(topic => topic.id)))}>选择未扫描专题</button>
            <button type="button" onClick={() => setSelectedTopicIds(new Set())}>清空选择</button>
          </div>
          <div className="visual-picker-list" key={`${topicSearch}:${currentBatchPage}`}>
            {pagedTopicChoices.map(topic => {
              const record = scanRecords.find(item => item.topic_id === topic.id && item.scan_mode === scanHistoryMode(pickerMode));
              return <label key={topic.id}>
                <input type="checkbox" checked={selectedTopicIds.has(topic.id)} onChange={event => selectRows([topic], event.target.checked)} />
                <span>{topic.title}</span>
                <small>{record ? `已扫描 · ${new Date(record.scanned_at).toLocaleDateString("zh-CN")} · ${record.suggestion_count} 条建议` : topicsWithVisuals.has(topic.id) ? "已有图示" : "未扫描"}</small>
              </label>;
            })}
            {!visibleTopicChoices.length && <p>没有匹配的专题。</p>}
          </div>
          <nav className="visual-list-pagination visual-batch-nav" aria-label="扫描专题分页">
            <span>匹配 {visibleTopicChoices.length} 个 · 共 {batchPageCount} 页</span>
            <div>
              <button type="button" disabled={!currentBatchPage} onClick={() => setBatchPage(0)}>首页</button>
              <button type="button" disabled={!currentBatchPage} onClick={() => setBatchPage(currentBatchPage - 1)}>上一页</button>
              <select aria-label="跳转到指定页" disabled={batchPageCount === 1} value={currentBatchPage} onChange={event => setBatchPage(Number(event.target.value))}>
                {Array.from({ length: batchPageCount }, (_, page) => <option key={page} value={page}>第 {page + 1} 页</option>)}
              </select>
              <button type="button" disabled={currentBatchPage >= batchPageCount - 1} onClick={() => setBatchPage(currentBatchPage + 1)}>下一页</button>
              <button type="button" disabled={currentBatchPage >= batchPageCount - 1} onClick={() => setBatchPage(batchPageCount - 1)}>末页</button>
            </div>
          </nav>
          <div className="visual-picker-footer">
            <button type="button" onClick={() => setPickerMode(null)}>取消</button>
            <button type="button" disabled={!selectedTopicIds.size || !!busy || !canScan} onClick={() => void scan(pickerMode, [...selectedTopicIds])}>{pickerMode === "structure" ? "开始评估" : "开始扫描"} {selectedTopicIds.size} 个专题</button>
          </div>
        </div>}
        {progress && <p className="visual-progress" role="status">{progress}</p>}
      </section>
      <section className="visual-manual"><div><h2>生成手绘讲解图</h2><p>选择一个知识点，描述需要解释的结构或流程。提交后可继续操作页面；生成成功会自动通过审核。</p></div><ModelGroupPicker groups={imageModelGroups} selectedId={selectedImageModelGroupId} status={imageModelGroupsStatus} label="视觉模型分组" description="手绘讲解图与图片建议生成使用所选视觉模型配置" drawerCategory="视觉模型配置" namePlaceholder="例如：手绘生图" urlPlaceholder="https://dashscope.aliyuncs.com 或 https://example.com/v1" modelPlaceholder="例如：qwen-image-2.1-pro" disabled={!!busy} onSelect={selectImageModelGroup} onSave={draft => saveModelGroupByKind("image", draft)} /><div className="visual-manual-fields"><select aria-label="选择知识点" value={manualPointId} onChange={event => setManualPointId(event.target.value)}>{points.map(point => <option key={point.id} value={point.id}>{point.title}</option>)}</select><textarea aria-label="图片描述" placeholder="例如：画出 Redis AOF 写入、缓冲区、刷盘的先后关系；手绘讲解风，箭头清晰，不添加正文以外的机制。" value={manualPrompt} onChange={event => setManualPrompt(event.target.value)} rows={3} /><button disabled={!!busy || !canGenerateImage || !manualPointId || !manualPrompt.trim()} onClick={() => void createImage()}>{busy === "create" ? "提交中…" : "生成图片"}</button></div></section>
      <section className="visual-suggestions"><div className="visual-section-heading"><h2>视觉增强建议</h2><span>{visuals.length} 项</span>
        {reviewTab === "pending" && pendingCount > 0 && <button type="button" className="visual-approve-topic"
          disabled={!!busy || loading || !approvals.length} onClick={() => void approveTopic()}>
          {busy === "approve-topic" ? "审批中…" : `一键通过本专题（${approvals.length}）`}
        </button>}
      </div>
      {reviewTab === "pending" && pendingCount > 0 && <p className="visual-approval-hint">通过本专题所有分页中可审核的SVG、已有流程图和表格，含当前修改。图片生成成功后自动通过。</p>}
      <div className="visual-review-tabs" role="tablist" aria-label="视觉建议审核状态">{(["pending", "approved", "rejected"] as const).map(status => <button key={status} type="button" role="tab" id={`visual-tab-${status}`} aria-controls="visual-review-panel" aria-selected={reviewTab === status} className={reviewTab === status ? "active" : ""} onClick={() => { setReviewTab(status); setReviewPage(0); setReviewNotice(""); }}>{status === "pending" ? "待审核" : status === "approved" ? "已通过" : "未通过"}<span>{status === "pending" ? pendingCount : status === "approved" ? approvedCount : rejectedCount}</span></button>)}</div>{reviewNotice && <p className="visual-review-notice" role="status">{reviewNotice}</p>}<div id="visual-review-panel" role="tabpanel" aria-labelledby={`visual-tab-${reviewTab}`}>{loading ? <p>正在读取建议…</p> : shownVisuals.length ? pagedVisuals.map(visual => {
        const point = points.find(item => item.id === visual.knowledge_point_id);
        const src = visual.storage_path ? diagramPath(visual.storage_path) ?? db?.storage.from("knowledge-visuals").getPublicUrl(visual.storage_path).data.publicUrl : null;
        return <article className="visual-row" key={visual.id}><div className="visual-row-head"><span className={`visual-kind kind-${visual.visual_type}`}>{visual.visual_type === "image" ? "手绘图片" : visual.visual_type === "svg" ? "SVG 图解" : visual.visual_type === "mermaid" ? "流程图" : visual.visual_type === "table" ? "对比表" : visual.visual_type.toUpperCase()}</span><span className="visual-status">{visual.generation_status === "running" ? "图片生成中" : visual.generation_status === "failed" ? "生成失败" : visual.status === "approved" ? "已通过" : visual.status === "rejected" ? "未通过" : "待审核"}</span>{visual.priority_score !== null && <span className="visual-score">视觉收益 {visual.priority_score.toFixed(1)} / 5</span>}</div><h3>{visual.title}</h3><p className="visual-point-name">{isTopicOverview(visual) && point ? "专题总览 · 展示在第一章前" : point?.title || `原知识点「${visual.point_title}」已替换，请重新关联`}{visual.replaces_mermaid ? " · 替换原 Mermaid" : ""}</p>{!point && <select aria-label={`为${visual.title}重新关联知识点`} defaultValue="" onChange={event => void reattach(visual, event.target.value)} disabled={!!busy}><option value="">选择新的知识点</option>{points.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select>}{visual.rationale && <p className="visual-rationale">{visual.rationale}</p>}
          {src && <div className="visual-preview"><Image src={src} alt={visual.caption || visual.title} width={1536} height={1024} unoptimized /></div>}
          {visual.visual_type === "svg" && <figure className="point-visual point-visual--svg"><SvgDiagram source={drafts[visual.id] ?? visual.source_content} title={visual.title} />{visual.caption && <figcaption>{visual.caption}</figcaption>}</figure>}
          {visual.visual_type === "mermaid" && <MermaidDiagram source={drafts[visual.id] ?? visual.source_content} />}
          {visual.visual_type === "table" && <MarkdownContent content={drafts[visual.id] ?? visual.source_content} />}
          {visual.status === "pending" && <><label className="visual-prompt-label" htmlFor={`visual-source-${visual.id}`}>{visual.visual_type === "image" ? "图片描述" : visual.visual_type === "svg" ? "SVG 源码" : visual.visual_type === "mermaid" ? "Mermaid 源码" : "Markdown 表格"}</label><textarea id={`visual-source-${visual.id}`} value={drafts[visual.id] ?? visual.source_content} onChange={event => setDrafts(current => ({ ...current, [visual.id]: event.target.value }))} disabled={busy === "approve-topic" || visual.generation_status === "running"} rows={visual.visual_type === "image" ? 3 : 5} />{visual.generation_error && <p className="visual-error-inline">{visual.generation_error}</p>}<div className="visual-row-actions">{visual.visual_type === "image" && <button disabled={!!busy || !canGenerateImage || visual.generation_status === "running"} onClick={() => void generate(visual)}>{visual.generation_status === "running" ? "生成中…" : busy === visual.id ? "提交中…" : src ? "重新生成" : "生成图片"}</button>}{visual.visual_type !== "image" && <button disabled={!!busy} onClick={() => void save(visual, "approve")}>审核通过</button>}<button disabled={!!busy || visual.generation_status === "running"} onClick={() => void save(visual, "save")}>保存修改</button><button disabled={!!busy || visual.generation_status === "running"} onClick={() => void save(visual, "reject")}>标记未通过</button></div></>}
          {visual.status === "approved" && <div className="visual-row-actions"><button disabled={!!busy} onClick={() => void save(visual, "restore")}>撤回到待审核</button><button disabled={!!busy} onClick={() => void remove(visual)}>删除图示</button></div>}
          {visual.status === "rejected" && <div className="visual-row-actions"><button disabled={!!busy} onClick={() => void save(visual, "restore")}>恢复到待审核</button><button disabled={!!busy} onClick={() => void remove(visual)}>删除建议</button></div>}
        </article>;
      }) : <div className="visual-empty">{reviewTab === "pending" ? "没有待审核建议。可以扫描专题，或选择知识点生成手绘讲解图。" : reviewTab === "approved" ? "还没有审核通过的图示。" : "还没有标记为未通过的建议。"}</div>}</div>{reviewPageCount > 1 && <div className="visual-list-pagination"><span>共 {shownVisuals.length} 项 · 第 {currentReviewPage + 1} / {reviewPageCount} 页</span><div><button type="button" disabled={currentReviewPage === 0} onClick={() => setReviewPage(currentReviewPage - 1)}>上一页</button><button type="button" disabled={currentReviewPage >= reviewPageCount - 1} onClick={() => setReviewPage(currentReviewPage + 1)}>下一页</button></div></div>}</section>
      <section className="visual-uncovered"><h2>尚未添加图示</h2><p>这些知识点还没有建议；简单定义题可以保持纯文字。</p><div>{points.filter(point => !occupied.has(point.id)).map(point => <button key={point.id} onClick={() => { setManualPointId(point.id); document.querySelector(".visual-manual")?.scrollIntoView({ behavior: "smooth" }); }}>{point.title}</button>)}</div></section>
    </> : <div className="visual-empty">知识库暂无已发布专题。</div>}
    {!!jobs.length && <section className="visual-history"><h2>最近任务</h2><ul>{jobs.map(job => <li key={job.id}><span>{job.scan_mode === "library" ? "整个知识库" : job.scan_mode === "structure" ? batchLabels.structure : job.scan_mode === "mermaid" ? batchLabels.mermaid : job.scan_mode === "image" ? "图片生成" : "单个专题"}</span><span>{job.status === "approved" ? "已审核" : job.status === "completed" ? "完成" : job.status === "running" ? "进行中" : job.status === "cancelled" ? "已停止" : "失败"}</span>{job.scan_mode !== "image" && <span>{job.scanned_topics} 个专题 · {job.suggested_count} 条建议</span>}<time>{new Date(job.created_at).toLocaleString("zh-CN")}</time>{job.status === "running" && batchModes.some(mode => mode === job.scan_mode) && <button disabled={!!busy} onClick={() => void stopExistingJob(job.id)}>停止</button>}{job.error_message && <small>{job.error_message}</small>}</li>)}</ul></section>}
  </main>;
}
