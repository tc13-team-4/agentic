import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "https://tc-backend-tx89.onrender.com";

const USE_PROXY = process.env.NEXT_PUBLIC_USE_API_PROXY === "true";
const SESSION_STORAGE_KEY = "doxa-demo-state-v2";

export class ApiClientError extends Error {
  status?: number;
  code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

function getStoredAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      session?: { accessToken?: string } | null;
    };
    return parsed?.session?.accessToken ?? null;
  } catch {
    return null;
  }
}

export const apiClient = axios.create({
  baseURL:
    USE_PROXY && typeof window !== "undefined" ? "/api" : API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (!config.headers.Authorization) {
    const token = getStoredAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const status = error.response?.status;
    const errPayload = error.response?.data?.error;
    let message = status ? `API error (${status})` : error.message || "Network error";
    if (errPayload?.message) {
      message = `${errPayload.message}${errPayload.code ? ` [${errPayload.code}]` : ""}`;
    }
    return Promise.reject(new ApiClientError(message, status, errPayload?.code));
  }
);
