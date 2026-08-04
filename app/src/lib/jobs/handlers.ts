/**
 * The one import that pulls every job-handler module in, so instrumentation.ts
 * has a single side-effect target. Each surface registers its own queues from
 * its own file — add an import here when a new surface grows a job.
 */
import "@/lib/drift/job";
import "@/lib/ingest/extract";
import "@/lib/insights/job";
import "@/lib/reason/job";
