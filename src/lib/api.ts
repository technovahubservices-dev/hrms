// REST client for the Novora backend (server/). When VITE_API_URL is set the
// app runs against the Novora API when VITE_API_URL is set; otherwise local demo mode is available.
import type { Database, AppNotification } from "./types";

const BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "novora.token";

export const apiConfigured = Boolean(BASE);

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) =>
  t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);

export async function req(path: string, options: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      msg = (await res.json()).error || msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

export async function payrollDownload(path:string,filename:string){
 const r=await fetch(BASE+'/api/payroll/'+path,{headers:{Authorization:'Bearer '+getToken()}})
 if(!r.ok)throw Error('Download failed. Check your permissions.')
 const link=document.createElement('a');link.href=URL.createObjectURL(await r.blob());link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)
}
export const api = {
  configured: apiConfigured,

  async login(email: string, password: string) {
    const data = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setToken(data.token);
    return data.user;
  },

  async register(name: string, email: string, password: string) {
    const data = await req("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setToken(data.token);
    return data.user;
  },

  logout() {
    setToken(null);
  },

  getState(): Promise<Database> {
    return req("/api/state");
  },

  getNotifications(): Promise<AppNotification[]> {
    return req("/api/notifications");
  },
  markNotificationRead(id: string) {
    return req(`/api/notifications/${id}/read`, { method: "PATCH" });
  },
  markAllNotificationsRead() {
    return req("/api/notifications/read-all", { method: "PATCH" });
  },

  // Fire-and-forget persistence — the UI updates optimistically and syncs.
  put(entity: string, id: string, body: unknown) {
    void req(`/api/${entity}/${id}`, { method: "PUT", body: JSON.stringify(body) }).catch(() => {});
  },
  patch(entity: string, id: string, body: unknown) {
    void req(`/api/${entity}/${id}`, { method: "PATCH", body: JSON.stringify(body) }).catch(() => {});
  },
  del(entity: string, id: string) {
    void req(`/api/${entity}/${id}`, { method: "DELETE" }).catch(() => {});
  },

  attendanceGet<T>(path: string): Promise<T> {
    if (!apiConfigured) return Promise.reject(new Error("Attendance requires the Novora backend; browser demo mode is disabled."));
    return req(`/api/attendance${path}`) as Promise<T>;
  },
  attendancePost<T>(path: string, body?: unknown): Promise<T> {
    if (!apiConfigured) return Promise.reject(new Error("Attendance requires the Novora backend; browser demo mode is disabled."));
    return req(`/api/attendance${path}`, { method: "POST", body: JSON.stringify(body ?? {}) }) as Promise<T>;
  },
  attendancePut<T>(path: string, body: unknown): Promise<T> {
    if (!apiConfigured) return Promise.reject(new Error("Attendance requires the Novora backend; browser demo mode is disabled."));
    return req(`/api/attendance${path}`, { method: "PUT", body: JSON.stringify(body) }) as Promise<T>;
  },
  attendancePatch<T>(path: string, body: unknown): Promise<T> {
    if (!apiConfigured) return Promise.reject(new Error("Attendance requires the Novora backend; browser demo mode is disabled."));
    return req(`/api/attendance${path}`, { method: "PATCH", body: JSON.stringify(body) }) as Promise<T>;
  },
  attendanceDelete<T>(path: string): Promise<T> {
    if (!apiConfigured) return Promise.reject(new Error("Attendance requires the Novora backend; browser demo mode is disabled."));
    return req(`/api/attendance${path}`, { method: "DELETE" }) as Promise<T>;
  },
};
