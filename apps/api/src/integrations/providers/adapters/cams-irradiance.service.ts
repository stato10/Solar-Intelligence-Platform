import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describeError } from "../../../common/describe-error";
import {
  CAMS_DATASET,
  CamsHour,
  camsRequestInputs,
  hasDaylightGap,
  insideCamsCoverage,
  parseCamsCsv,
  round4,
  utcDatesForLocalDay,
  wholeHourOffset
} from "./cams-irradiance";

/** One location and local day, as the period-weather orchestrator asks for it. */
export interface CamsDayRequest {
  latitude: number;
  longitude: number;
  /** YYYY-MM-DD, site-local. */
  date: string;
  timezone: string;
}

/** A run of whole UTC days, as the typical-year calculation asks for it (ADR-0020). */
export interface CamsRangeRequest {
  latitude: number;
  longitude: number;
  /** YYYY-MM-DD, UTC, both included. */
  first: string;
  last: string;
}

interface CamsJob extends CamsRangeRequest {
  label: string;
  maxBytes: number;
  /** What to do with the hours; throwing marks the job failed, to be asked again later. */
  finish: (hours: CamsHour[]) => Promise<void> | void;
}

type CacheEntry = { status: "ready"; hours: CamsHour[] } | { status: "failed"; retryAfter: number };

/** ADS limit is 500 requests/user/day (2026-02); stay below it. */
export const DEFAULT_DAILY_BUDGET = 400;
const CACHE_LIMIT = 1000;
const REQUEST_TIMEOUT_MS = 15_000;
/** A job that is still queued after this long is given up (ADS: "normally a few minutes"). */
const JOB_DEADLINE_MS = 20 * 60_000;
const FIRST_POLL_MS = 5_000;
const MAX_POLL_MS = 60_000;
/** A failed day is not asked again for this long. */
const FAILED_RETRY_MS = 60 * 60_000;
/** CAMS had not processed the whole day yet: ask again a little later. */
const INCOMPLETE_RETRY_MS = 2 * 60 * 60_000;
/** ADS refused this one request (location, date): do not resend it today. */
const REJECTED_RETRY_MS = 24 * 60 * 60_000;
/** This many rejected requests in a row and the service stops (ECMWF suspends such accounts). */
const MAX_CONSECUTIVE_REJECTIONS = 3;
/** Result files are a few kB for two days of hourly values. */
const MAX_RESULT_BYTES = 1_000_000;
/** Three years of hourly values are about 3.2 MB. */
const MAX_RANGE_RESULT_BYTES = 8_000_000;
const JOB_ID = /^[A-Za-z0-9-]{1,128}$/;
/** Hosts the ADS result link may point to (ECMWF object store or ADS itself). */
const RESULT_HOST_SUFFIXES = [".ecmwf.int", ".copernicus.eu"];

export type Sleep = (ms: number) => Promise<void>;
const defaultSleep: Sleep = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

/**
 * CAMS all-sky irradiance from the Copernicus Atmosphere Data Store
 * (ADR-0013). ADS is a job queue (submit, poll, download), usually minutes,
 * so callers never wait: `cached()` answers from memory and `request()`
 * queues a background job whose result a later call finds. Jobs run one at a
 * time (ECMWF asks for sequential requests) within a daily budget. Without
 * CAMS_ADS_API_KEY the service is off. After an ADS 4xx on submit the
 * service stops for the process lifetime, because ECMWF disables accounts
 * that keep sending invalid requests.
 */
@Injectable()
export class CamsIrradianceService implements OnModuleDestroy {
  private readonly logger = new Logger(CamsIrradianceService.name);
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly dailyBudget: number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly queue = new Map<string, CamsJob>();
  private draining: Promise<void> | null = null;
  private inFlight: string | null = null;
  private stopped = false;
  private budgetDay = "";
  private budgetUsed = 0;
  private consecutiveRejections = 0;
  /** Seams for tests; Nest injects only the ConfigService. */
  fetchFn: typeof fetch = (...args) => fetch(...args);
  sleep: Sleep = defaultSleep;
  now: () => number = () => Date.now();

  constructor(configService: ConfigService) {
    this.baseUrl = (configService.get<string>("app.cams.adsBaseUrl") ?? "https://ads.atmosphere.copernicus.eu/api").replace(/\/+$/, "");
    this.apiKey = configService.get<string>("app.cams.apiKey") ?? "";
    const budget = Number(configService.get<number>("app.cams.dailyRequestBudget") ?? DEFAULT_DAILY_BUDGET);
    this.dailyBudget = Number.isFinite(budget) && budget > 0 ? Math.min(Math.floor(budget), 500) : DEFAULT_DAILY_BUDGET;
  }

  get enabled(): boolean {
    return this.apiKey.trim() !== "" && !this.stopped;
  }

  onModuleDestroy(): void {
    this.stopped = true;
    this.queue.clear();
  }

  /** Cached hours for the day, or null when there are none (yet). */
  cached(request: CamsDayRequest): CamsHour[] | null {
    const entry = this.cache.get(cacheKey(request));
    return entry?.status === "ready" ? entry.hours : null;
  }

  /** Whether CAMS can serve this location and day at all (coverage, time zone). */
  supports(request: CamsDayRequest): boolean {
    return insideCamsCoverage(request.latitude, request.longitude) && wholeHourOffset(request.date, request.timezone);
  }

  /**
   * Queue a background fetch. Returns true when a job for the day is queued
   * or running (an answer may come), false when none will: cached, recently
   * failed, unsupported, out of budget or the service is off.
   */
  request(request: CamsDayRequest): boolean {
    if (!this.enabled || !this.supports(request)) return false;
    const key = cacheKey(request);
    const { first, last } = utcDatesForLocalDay(request.date, request.timezone);
    return this.enqueue(key, {
      label: request.date,
      latitude: request.latitude,
      longitude: request.longitude,
      first,
      last,
      maxBytes: MAX_RESULT_BYTES,
      finish: (hours) => {
        if (hasDaylightGap(hours)) {
          this.logger.warn(`CAMS has not processed all of ${request.date} yet; asking again later.`);
          this.store(key, { status: "failed", retryAfter: this.now() + INCOMPLETE_RETRY_MS });
        } else {
          this.store(key, { status: "ready", hours });
        }
      }
    });
  }

  /**
   * Queue a background fetch of several years. The hours go to `use` once and
   * are not kept in memory; the caller stores what it needs. Same answer as
   * `request()`, and the same queue, budget and retry rules.
   */
  requestRange(range: CamsRangeRequest, use: (hours: CamsHour[]) => Promise<void>): boolean {
    if (!this.enabled || !insideCamsCoverage(range.latitude, range.longitude)) return false;
    const key = `range:${round4(range.latitude)}:${round4(range.longitude)}:${range.first}:${range.last}`;
    return this.enqueue(key, { ...range, label: `${range.first} to ${range.last}`, maxBytes: MAX_RANGE_RESULT_BYTES, finish: use });
  }

  private enqueue(key: string, job: CamsJob): boolean {
    if (this.queue.has(key) || this.inFlight === key) return true;
    const entry = this.cache.get(key);
    if (entry?.status === "ready") return false;
    if (entry?.status === "failed" && entry.retryAfter > this.now()) return false;
    if (!this.hasBudget()) return false;
    this.queue.set(key, job);
    void this.drain();
    return true;
  }

  /** Works through the queue; resolves when it is empty. One worker at a time. */
  drain(): Promise<void> {
    if (!this.draining) {
      this.draining = this.work().finally(() => {
        this.draining = null;
        // A day queued while the worker was finishing gets its own run.
        if (this.queue.size > 0 && this.enabled) void this.drain();
      });
    }
    return this.draining;
  }

  private async work(): Promise<void> {
    while (this.queue.size > 0 && this.enabled) {
      const [key, job] = this.queue.entries().next().value as [string, CamsJob];
      this.queue.delete(key);
      if (!this.takeBudget()) {
        this.logger.warn("CAMS daily request budget spent; further requests wait until tomorrow (UTC).");
        this.queue.clear();
        break;
      }
      this.inFlight = key;
      try {
        await job.finish(await this.fetchHours(job));
      } catch (error) {
        const rejected = error instanceof CamsRequestRejected;
        this.logger.warn(`CAMS irradiance unavailable for ${job.label}: ${describeError(error)}`);
        this.store(key, { status: "failed", retryAfter: this.now() + (rejected ? REJECTED_RETRY_MS : FAILED_RETRY_MS) });
      } finally {
        this.inFlight = null;
      }
    }
  }

  private hasBudget(): boolean {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (day !== this.budgetDay) {
      this.budgetDay = day;
      this.budgetUsed = 0;
    }
    return this.budgetUsed + this.queue.size < this.dailyBudget;
  }

  /** Called after the job left the queue, so the queue no longer counts it. */
  private takeBudget(): boolean {
    if (!this.hasBudget()) return false;
    this.budgetUsed += 1;
    return true;
  }

  private store(key: string, entry: CacheEntry): void {
    if (!this.cache.has(key) && this.cache.size >= CACHE_LIMIT) {
      this.cache.delete(this.cache.keys().next().value as string);
    }
    this.cache.set(key, entry);
  }

  private async fetchHours(job: CamsJob): Promise<CamsHour[]> {
    const inputs = camsRequestInputs(job);
    const submitted = await this.call(`${this.baseUrl}/retrieve/v1/processes/${CAMS_DATASET}/execution`, {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ inputs })
    });
    if (submitted.status === 401 || submitted.status === 403) {
      // Bad token or licence not accepted: every request would fail the same way.
      this.stopped = true;
      throw new Error(`ADS refused the token (HTTP ${submitted.status}); CAMS is off until restart.`);
    }
    if (submitted.status >= 400 && submitted.status < 500 && submitted.status !== 429) {
      // This request was invalid (location, date). Do not resend it, and stop
      // if it keeps happening: ECMWF disables accounts that send invalid requests.
      this.consecutiveRejections += 1;
      if (this.consecutiveRejections >= MAX_CONSECUTIVE_REJECTIONS) this.stopped = true;
      throw new CamsRequestRejected(`ADS rejected the CAMS request (HTTP ${submitted.status}).`);
    }
    if (!submitted.ok) throw new Error(`ADS submit failed (HTTP ${submitted.status}).`);
    this.consecutiveRejections = 0;
    const jobId = readJobId(await submitted.json());

    const jobUrl = `${this.baseUrl}/retrieve/v1/jobs/${jobId}`;
    const deadline = this.now() + JOB_DEADLINE_MS;
    let wait = FIRST_POLL_MS;
    for (;;) {
      await this.sleep(wait);
      if (this.stopped) throw new Error("CAMS service stopped.");
      const statusResponse = await this.call(jobUrl, { method: "GET", headers: this.authHeaders() });
      if (!statusResponse.ok) throw new Error(`ADS job status failed (HTTP ${statusResponse.status}).`);
      const status = readStatus(await statusResponse.json());
      if (status === "successful") break;
      if (status !== "accepted" && status !== "running") throw new Error(`ADS job ended as ${status}.`);
      if (this.now() > deadline) throw new Error("ADS job did not finish in time.");
      wait = Math.min(wait * 1.5, MAX_POLL_MS);
    }

    const resultsResponse = await this.call(`${jobUrl}/results`, { method: "GET", headers: this.authHeaders() });
    if (!resultsResponse.ok) throw new Error(`ADS results failed (HTTP ${resultsResponse.status}).`);
    const href = new URL(readResultHref(await resultsResponse.json()), `${jobUrl}/results`);
    if (href.protocol !== "https:" || !RESULT_HOST_SUFFIXES.some((suffix) => href.hostname.endsWith(suffix))) {
      throw new Error(`ADS result link points to an unexpected host (${href.hostname}).`);
    }
    // The token goes only to the ADS host itself; the object-store link is presigned.
    const sameHost = href.origin === new URL(this.baseUrl).origin;
    const file = await this.call(href.toString(), { method: "GET", headers: sameHost ? this.authHeaders() : {} });
    if (!file.ok) throw new Error(`CAMS result download failed (HTTP ${file.status}).`);
    return parseCamsCsv(await readLimited(file, job.maxBytes));
  }

  private authHeaders(): Record<string, string> {
    return { "PRIVATE-TOKEN": this.apiKey };
  }

  private async call(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await this.fetchFn(url, { ...init, redirect: "error", signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}

class CamsRequestRejected extends Error {}

/** Read a body as text, refusing more than `maxBytes` without buffering it all. */
async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("CAMS result file is unexpectedly large.");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("CAMS result file is unexpectedly large.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Same location (about 10 m), same local day. The plane is applied later, so it is not part of the key. */
function cacheKey(request: CamsDayRequest): string {
  return `${round4(request.latitude)}:${round4(request.longitude)}:${request.timezone}:${request.date}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function readJobId(body: unknown): string {
  const id = isRecord(body) ? body.jobID ?? body.jobId : undefined;
  if (typeof id !== "string" || !JOB_ID.test(id)) throw new Error("ADS submit answer has no valid job id.");
  return id;
}

function readStatus(body: unknown): string {
  const status = isRecord(body) ? body.status : undefined;
  if (typeof status !== "string") throw new Error("ADS job answer has no status.");
  return status;
}

function readResultHref(body: unknown): string {
  const asset = isRecord(body) && isRecord(body.asset) && isRecord(body.asset.value) ? body.asset.value : undefined;
  const href = asset?.href;
  if (typeof href !== "string" || href === "") throw new Error("ADS results answer has no file link.");
  return href;
}
