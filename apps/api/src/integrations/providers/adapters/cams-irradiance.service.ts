import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { describeError } from "../../../common/describe-error";
import { CAMS_DATASET, CamsHour, camsRequestInputs, parseCamsCsv, round4, utcDatesForLocalDay } from "./cams-irradiance";

/** One location and local day, as the period-weather orchestrator asks for it. */
export interface CamsDayRequest {
  latitude: number;
  longitude: number;
  /** YYYY-MM-DD, site-local. */
  date: string;
  timezone: string;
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
/** Result files are a few kB for two days of hourly values. */
const MAX_RESULT_BYTES = 1_000_000;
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
  private readonly queue = new Map<string, CamsDayRequest>();
  private draining: Promise<void> | null = null;
  private stopped = false;
  private budgetDay = "";
  private budgetUsed = 0;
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

  /** Queue a background fetch unless it is cached, queued, recently failed or the service is off. */
  request(request: CamsDayRequest): void {
    if (!this.enabled) return;
    const key = cacheKey(request);
    const entry = this.cache.get(key);
    if (entry?.status === "ready" || this.queue.has(key)) return;
    if (entry?.status === "failed" && entry.retryAfter > this.now()) return;
    this.queue.set(key, request);
    void this.drain();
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
      const [key, request] = this.queue.entries().next().value as [string, CamsDayRequest];
      this.queue.delete(key);
      if (!this.takeBudget()) {
        this.logger.warn("CAMS daily request budget spent; further days wait until tomorrow (UTC).");
        this.queue.clear();
        break;
      }
      try {
        const hours = await this.fetchDay(request);
        this.store(key, { status: "ready", hours });
      } catch (error) {
        this.logger.warn(`CAMS irradiance unavailable for ${request.date}: ${describeError(error)}`);
        this.store(key, { status: "failed", retryAfter: this.now() + FAILED_RETRY_MS });
      }
    }
  }

  private takeBudget(): boolean {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (day !== this.budgetDay) {
      this.budgetDay = day;
      this.budgetUsed = 0;
    }
    if (this.budgetUsed >= this.dailyBudget) return false;
    this.budgetUsed += 1;
    return true;
  }

  private store(key: string, entry: CacheEntry): void {
    if (!this.cache.has(key) && this.cache.size >= CACHE_LIMIT) {
      this.cache.delete(this.cache.keys().next().value as string);
    }
    this.cache.set(key, entry);
  }

  private async fetchDay(request: CamsDayRequest): Promise<CamsHour[]> {
    const { first, last } = utcDatesForLocalDay(request.date, request.timezone);
    const inputs = camsRequestInputs({ latitude: request.latitude, longitude: request.longitude, first, last });
    const submitted = await this.call(`${this.baseUrl}/retrieve/v1/processes/${CAMS_DATASET}/execution`, {
      method: "POST",
      headers: { ...this.authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ inputs })
    });
    if (submitted.status >= 400 && submitted.status < 500 && submitted.status !== 429) {
      // Invalid request, missing licence or bad token: never repeat it automatically.
      this.stopped = true;
      throw new Error(`ADS rejected the CAMS request (HTTP ${submitted.status}); CAMS is off until restart.`);
    }
    if (!submitted.ok) throw new Error(`ADS submit failed (HTTP ${submitted.status}).`);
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
    const text = await file.text();
    if (text.length > MAX_RESULT_BYTES) throw new Error("CAMS result file is unexpectedly large.");
    return parseCamsCsv(text);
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
