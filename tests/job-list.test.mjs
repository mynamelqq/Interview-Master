import test from "node:test";
import assert from "node:assert/strict";
import { mergeJobs, pollFilter, toJob, jobFields } from "../lib/job-list.ts";
import { diagramPath } from "../lib/diagram-path.ts";

test("polling preserves history and catches completions of older jobs", () => {
  const first = {
    id: "1",
    created_at: "2026-12-10T00:00:00Z",
    status: "running",
  };
  const next = {
    id: "2",
    created_at: "2026-12-12T00:00:00Z",
    status: "completed",
    finished_at: "2026-12-12T00:00:00.123456Z",
  };
  assert.match(pollFilter([first]), /finished_at.not.is.null/);
  assert.match(
    pollFilter([first, next]),
    /finished_at.gte.2026-12-12T00:00:00.123Z/,
  );
  const done = { ...first, status: "completed" };
  assert.deepEqual(mergeJobs([first, next], [done, next]), [next, done]);
  assert.ok(!jobFields.split(",").includes("raw_output"));
  assert.equal(
    toJob({ ...first, completed_sections: 3 }).raw_output.completed_sections,
    3,
  );
});

test("only generated public raster paths use diagram cache", () => {
  const id = "01234567-89ab-cdef-0123-456789abcdef";
  const path = id + "/" + id + "-" + id + ".png";
  assert.equal(diagramPath(path), "/api/diagram/" + path);
  for (const bad of [
    "../" + path,
    path + "?x",
    path + ".svg",
    "https://example.com/" + path,
  ])
    assert.equal(diagramPath(bad), null);
});
