export type AccountRole =
  | "hiring_manager"
  | "hr_director"
  | "internal_recruiter"
  | "internal_evaluator"
  | "operational_assessor"
  | "candidate";

export type ManagerRequestStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "returned_for_clarification";

export type SearchMethodsStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "rejected";

export type ReviewStatus =
  | "not_reviewed"
  | "reviewed"
  | "pending_manager"
  | "advanced"
  | "rejected";

export interface LoginRequest {
  email: string;
  password: string;
  role?: AccountRole;
}

export interface LoginResponse {
  id: string;
  name: string;
  role: AccountRole;
  access_token: string;
}

export interface ApiManagerRequest {
  id: string;
  manager_id: string;
  job_title: string;
  job_responsibility: string;
  required_skills: string[];
  number_of_positions: number;
  additional_info: string | null;
  status: ManagerRequestStatus;
  returned_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface ManagerRequestInput {
  job_title: string;
  job_responsibility: string;
  required_skills: string[];
  number_of_positions: number;
  additional_info?: string | null;
}

export interface SearchMethod {
  type: string;
  provider?: string | null;
  description?: string | null;
  url?: string | null;
}

export interface ApiJobPost {
  id: string;
  manager_request_id: string;
  recruiter_id: string;
  title: string;
  description: string;
  location: string;
  qualifications: string;
  terms_of_employment: string | null;
  search_methods: SearchMethod[];
  search_methods_status: SearchMethodsStatus;
  search_methods_approved_at: string | null;
  search_methods_approved_by: string | null;
  version: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ApiApplicationDocument {
  name: string;
  url: string;
  uploaded_at: string;
}

export interface ApiApplication {
  id: string;
  job_post_id: string;
  job_post_version: number;
  candidate_id: string;
  resume_url: string;
  documents: ApiApplicationDocument[];
  submitted_at: string;
  created_at: string;
  updated_at: string;
  review_status: ReviewStatus;
  advancement_documents: string[] | null;
  review_id: string | null;
  reviewer_id: string | null;
  review_created_at: string | null;
  review_updated_at: string | null;
}

export interface ApiUser {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  created_at: string;
  updated_at: string;
}

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "https://tc-backend-tx89.onrender.com";

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `API error (${res.status})`;
    try {
      const errBody = (await res.json()) as {
        error?: { code?: string; message?: string };
      };
      if (errBody?.error?.message) {
        message = `${errBody.error.message}${errBody.error.code ? ` [${errBody.error.code}]` : ""}`;
      }
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const doxaApi = {
  health: () =>
    fetch(`${API_BASE_URL}/health`).then((r) => (r.ok ? r.text() : "DOWN")),

  login: (payload: LoginRequest) =>
    apiRequest<LoginResponse>("/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listUsers: (token: string) => apiRequest<ApiUser[]>("/users", {}, token),

  listManagerRequests: (token: string) =>
    apiRequest<ApiManagerRequest[]>("/manager-requests", {}, token),

  getManagerRequest: (token: string, id: string) =>
    apiRequest<ApiManagerRequest>(`/manager-requests/${id}`, {}, token),

  createManagerRequest: (token: string, payload: ManagerRequestInput) =>
    apiRequest<ApiManagerRequest>(
      "/manager-requests",
      { method: "POST", body: JSON.stringify(payload) },
      token
    ),

  updateManagerRequest: (
    token: string,
    id: string,
    payload: ManagerRequestInput
  ) =>
    apiRequest<ApiManagerRequest>(
      `/manager-requests/${id}`,
      { method: "PUT", body: JSON.stringify(payload) },
      token
    ),

  approveManagerRequest: (token: string, id: string, note?: string) =>
    apiRequest<ApiManagerRequest>(
      `/manager-requests/${id}/approve`,
      { method: "POST", body: JSON.stringify({ note: note ?? null }) },
      token
    ),

  rejectManagerRequest: (token: string, id: string, note?: string) =>
    apiRequest<ApiManagerRequest>(
      `/manager-requests/${id}/reject`,
      { method: "POST", body: JSON.stringify({ note: note ?? null }) },
      token
    ),

  returnManagerRequest: (token: string, id: string, reason: string) =>
    apiRequest<ApiManagerRequest>(
      `/manager-requests/${id}/return`,
      { method: "POST", body: JSON.stringify({ reason }) },
      token
    ),

  createJobPost: (
    token: string,
    payload: {
      manager_request_id: string;
      location: string;
      terms_of_employment?: string | null;
    }
  ) =>
    apiRequest<ApiJobPost>(
      "/job-posts",
      { method: "POST", body: JSON.stringify(payload) },
      token
    ),

  updateJobPost: (
    token: string,
    id: string,
    payload: {
      title: string;
      description: string;
      location: string;
      qualifications: string;
      terms_of_employment?: string | null;
    }
  ) =>
    apiRequest<ApiJobPost>(
      `/job-posts/${id}`,
      { method: "PUT", body: JSON.stringify(payload) },
      token
    ),

  updateSearchMethods: (token: string, id: string, methods: SearchMethod[]) =>
    apiRequest<ApiJobPost>(
      `/job-posts/${id}/search-methods`,
      { method: "PUT", body: JSON.stringify({ methods }) },
      token
    ),

  approveSearchMethods: (token: string, id: string) =>
    apiRequest<ApiJobPost>(
      `/job-posts/${id}/search-methods/approve`,
      { method: "POST" },
      token
    ),

  rejectSearchMethods: (token: string, id: string) =>
    apiRequest<ApiJobPost>(
      `/job-posts/${id}/search-methods/reject`,
      { method: "POST" },
      token
    ),

  listApplications: (token: string, jobPostId?: string) => {
    const qs = jobPostId ? `?job_post_id=${encodeURIComponent(jobPostId)}` : "";
    return apiRequest<ApiApplication[]>(`/applications${qs}`, {}, token);
  },

  listAdvancedApplications: (token: string) =>
    apiRequest<ApiApplication[]>("/applications/advanced", {}, token),

  reviewApplication: (
    token: string,
    id: string,
    payload: {
      status: "pending_manager" | "advanced" | "rejected";
      advancement_documents?: string[] | null;
    }
  ) =>
    apiRequest<ApiApplication>(
      `/applications/${id}/review`,
      { method: "PUT", body: JSON.stringify(payload) },
      token
    ),

  managerDecisionOnApplication: (
    token: string,
    id: string,
    payload: {
      status: "advanced" | "rejected";
      advancement_documents?: string[] | null;
    }
  ) =>
    apiRequest<ApiApplication>(
      `/applications/${id}/review/manager-decision`,
      { method: "PUT", body: JSON.stringify(payload) },
      token
    ),
};
