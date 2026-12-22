import { apiClient } from "@/lib/api/axios-client";

export { API_BASE_URL, ApiClientError, apiClient } from "@/lib/api/axios-client";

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

export type InterviewResponseStatus = "pending" | "accepted" | "refused";
export type OverallAssessment = "excellent" | "good" | "average" | "poor";
export type CriterionMarkStatus = "draft" | "submitted";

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

export interface CreateApplicationInput {
  job_post_id: string;
  candidate_id: string;
  resume_url: string;
  documents?: Array<{ name: string; url: string }>;
}

export interface ApiUser {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  created_at: string;
  updated_at: string;
}

export interface ApiInterview {
  id: string;
  round_id: string;
  application_id: string;
  candidate_id: string;
  job_post_id: string;
  job_post_version: number;
  interview_type_id: string;
  evaluator_id: string;
  scheduled_at: string;
  status: "scheduled" | "not_scheduled";
  candidate_response: InterviewResponseStatus;
  location: string | null;
  type: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateInterviewInput {
  round_id: string;
  application_id: string;
  interview_type_id: string;
  evaluator_id: string;
  scheduled_at: string;
  location?: string | null;
  type?: string | null;
}

export interface UpdateInterviewScheduleInput {
  evaluator_id?: string;
  scheduled_at?: string;
}

export interface CreateEvaluationInput {
  skill_assessed: string;
  score?: number | null;
  max_score?: number;
  observations: string;
  reasoning: string;
  overall_assessment?: OverallAssessment | null;
}

export interface ApiEvaluation {
  id: string;
  interview_id: string;
  evaluator_id: string;
  skill_assessed: string;
  score: number | null;
  max_score: number;
  observations: string;
  reasoning: string;
  overall_assessment: OverallAssessment | null;
  created_at: string;
  updated_at: string;
}

export interface ApiFinalistCriterionMark {
  id: string;
  application_id: string;
  criterion: string;
  author_id: string;
  author_role: AccountRole;
  status: CriterionMarkStatus;
  percentage: number | null;
  note: string | null;
  evidence_revision: number;
  current_revision: number;
  created_at: string;
  updated_at: string;
}

export interface ApiFinalistCriterionMarkRevision {
  id: string;
  mark_id: string;
  revision_number: number;
  application_id: string;
  criterion: string;
  author_id: string;
  author_role: AccountRole;
  status: CriterionMarkStatus;
  percentage: number | null;
  note: string | null;
  evidence_revision: number;
  created_at: string;
}

export interface ApiCriterionStatusSummary {
  criterion: string;
  manager_status?: CriterionMarkStatus | null;
  hr_status?: CriterionMarkStatus | null;
  disagreement?: boolean;
  [key: string]: unknown;
}

export interface ApiApplicationFinalistMarksResponse {
  application_id: string;
  evidence_revision: number;
  marks: ApiFinalistCriterionMark[];
  criteria: ApiCriterionStatusSummary[];
}

function authConfig(token?: string) {
  return token
    ? { headers: { Authorization: `Bearer ${token}` } }
    : undefined;
}

export const doxaApi = {
  health: async (): Promise<string> => {
    try {
      const { data } = await apiClient.get<string>("/health", {
        responseType: "text",
      });
      return data;
    } catch {
      return "DOWN";
    }
  },

  authHealth: async (token?: string): Promise<unknown> => {
    const { data } = await apiClient.get("/auth", authConfig(token));
    return data;
  },

  login: async (payload: LoginRequest): Promise<LoginResponse> => {
    if (payload.role) {
      const { data } = await apiClient.post<LoginResponse>("/login", payload);
      return data;
    }

    const roles: AccountRole[] = [
      "hr_director",
      "hiring_manager",
      "internal_recruiter",
      "internal_evaluator",
      "operational_assessor",
      "candidate",
    ];
    let lastError: unknown;
    for (const candidateRole of roles) {
      try {
        const { data } = await apiClient.post<LoginResponse>("/login", {
          email: payload.email,
          password: payload.password,
          role: candidateRole,
        });
        return data;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  },

  listUsers: async (token?: string): Promise<ApiUser[]> => {
    const { data } = await apiClient.get<ApiUser[]>("/users", authConfig(token));
    return data;
  },

  deleteUser: async (token: string | undefined, id: string): Promise<void> => {
    await apiClient.delete(`/users/${id}`, authConfig(token));
  },

  listManagerRequests: async (token?: string): Promise<ApiManagerRequest[]> => {
    const { data } = await apiClient.get<ApiManagerRequest[]>(
      "/manager-requests",
      authConfig(token)
    );
    return data;
  },

  getManagerRequest: async (
    token: string | undefined,
    id: string
  ): Promise<ApiManagerRequest> => {
    const { data } = await apiClient.get<ApiManagerRequest>(
      `/manager-requests/${id}`,
      authConfig(token)
    );
    return data;
  },

  createManagerRequest: async (
    token: string | undefined,
    payload: ManagerRequestInput
  ): Promise<ApiManagerRequest> => {
    const { data } = await apiClient.post<ApiManagerRequest>(
      "/manager-requests",
      payload,
      authConfig(token)
    );
    return data;
  },

  updateManagerRequest: async (
    token: string | undefined,
    id: string,
    payload: ManagerRequestInput
  ): Promise<ApiManagerRequest> => {
    const { data } = await apiClient.put<ApiManagerRequest>(
      `/manager-requests/${id}`,
      payload,
      authConfig(token)
    );
    return data;
  },

  deleteManagerRequest: async (
    token: string | undefined,
    id: string
  ): Promise<void> => {
    await apiClient.delete(`/manager-requests/${id}`, authConfig(token));
  },

  approveManagerRequest: async (
    token: string | undefined,
    id: string,
    note?: string
  ): Promise<ApiManagerRequest> => {
    const { data } = await apiClient.post<ApiManagerRequest>(
      `/manager-requests/${id}/approve`,
      { note: note ?? null },
      authConfig(token)
    );
    return data;
  },

  rejectManagerRequest: async (
    token: string | undefined,
    id: string,
    note?: string
  ): Promise<ApiManagerRequest> => {
    const { data } = await apiClient.post<ApiManagerRequest>(
      `/manager-requests/${id}/reject`,
      { note: note ?? null },
      authConfig(token)
    );
    return data;
  },

  returnManagerRequest: async (
    token: string | undefined,
    id: string,
    reason: string
  ): Promise<ApiManagerRequest> => {
    const { data } = await apiClient.post<ApiManagerRequest>(
      `/manager-requests/${id}/return`,
      { reason },
      authConfig(token)
    );
    return data;
  },

  createJobPost: async (
    token: string | undefined,
    payload: {
      manager_request_id: string;
      location: string;
      terms_of_employment?: string | null;
    }
  ): Promise<ApiJobPost> => {
    const { data } = await apiClient.post<ApiJobPost>(
      "/job-posts",
      payload,
      authConfig(token)
    );
    return data;
  },

  updateJobPost: async (
    token: string | undefined,
    id: string,
    payload: {
      title: string;
      description: string;
      location: string;
      qualifications: string;
      terms_of_employment?: string | null;
    }
  ): Promise<ApiJobPost> => {
    const { data } = await apiClient.put<ApiJobPost>(
      `/job-posts/${id}`,
      payload,
      authConfig(token)
    );
    return data;
  },

  updateSearchMethods: async (
    token: string | undefined,
    id: string,
    methods: SearchMethod[]
  ): Promise<ApiJobPost> => {
    const { data } = await apiClient.put<ApiJobPost>(
      `/job-posts/${id}/search-methods`,
      { methods },
      authConfig(token)
    );
    return data;
  },

  approveSearchMethods: async (
    token: string | undefined,
    id: string
  ): Promise<ApiJobPost> => {
    const { data } = await apiClient.post<ApiJobPost>(
      `/job-posts/${id}/search-methods/approve`,
      undefined,
      authConfig(token)
    );
    return data;
  },

  rejectSearchMethods: async (
    token: string | undefined,
    id: string
  ): Promise<ApiJobPost> => {
    const { data } = await apiClient.post<ApiJobPost>(
      `/job-posts/${id}/search-methods/reject`,
      undefined,
      authConfig(token)
    );
    return data;
  },

  listApplications: async (
    token?: string,
    jobPostId?: string
  ): Promise<ApiApplication[]> => {
    const { data } = await apiClient.get<ApiApplication[]>("/applications", {
      ...(authConfig(token) ?? {}),
      params: jobPostId ? { job_post_id: jobPostId } : undefined,
    });
    return data;
  },

  createApplication: async (
    token: string | undefined,
    payload: CreateApplicationInput
  ): Promise<ApiApplication> => {
    const { data } = await apiClient.post<ApiApplication>(
      "/applications",
      payload,
      authConfig(token)
    );
    return data;
  },

  listAdvancedApplications: async (
    token?: string
  ): Promise<ApiApplication[]> => {
    const { data } = await apiClient.get<ApiApplication[]>(
      "/applications/advanced",
      authConfig(token)
    );
    return data;
  },

  reviewApplication: async (
    token: string | undefined,
    id: string,
    payload: {
      status: ReviewStatus;
      advancement_documents?: string[] | null;
    }
  ): Promise<ApiApplication> => {
    const { data } = await apiClient.put<ApiApplication>(
      `/applications/${id}/review`,
      payload,
      authConfig(token)
    );
    return data;
  },

  managerDecisionOnApplication: async (
    token: string | undefined,
    id: string,
    payload: {
      status: "advanced" | "rejected";
      advancement_documents?: string[] | null;
    }
  ): Promise<ApiApplication> => {
    const { data } = await apiClient.put<ApiApplication>(
      `/applications/${id}/review/manager-decision`,
      payload,
      authConfig(token)
    );
    return data;
  },

  createInterview: async (
    token: string | undefined,
    payload: CreateInterviewInput
  ): Promise<ApiInterview> => {
    const { data } = await apiClient.post<ApiInterview>(
      "/interviews",
      payload,
      authConfig(token)
    );
    return data;
  },

  updateInterviewSchedule: async (
    token: string | undefined,
    id: string,
    payload: UpdateInterviewScheduleInput
  ): Promise<ApiInterview> => {
    const { data } = await apiClient.patch<ApiInterview>(
      `/interviews/${id}`,
      payload,
      authConfig(token)
    );
    return data;
  },

  respondToInterview: async (
    token: string | undefined,
    id: string,
    candidate_response: "accepted" | "refused"
  ): Promise<ApiInterview> => {
    const { data } = await apiClient.put<ApiInterview>(
      `/interviews/${id}/response`,
      { candidate_response },
      authConfig(token)
    );
    return data;
  },

  evaluateInterview: async (
    token: string | undefined,
    id: string,
    payload: CreateEvaluationInput
  ): Promise<ApiEvaluation> => {
    const { data } = await apiClient.post<ApiEvaluation>(
      `/interviews/${id}/evaluate`,
      payload,
      authConfig(token)
    );
    return data;
  },

  listFinalistMarks: async (
    token: string | undefined,
    applicationId: string
  ): Promise<ApiApplicationFinalistMarksResponse> => {
    const { data } = await apiClient.get<ApiApplicationFinalistMarksResponse>(
      `/applications/${applicationId}/finalist-marks`,
      authConfig(token)
    );
    return data;
  },

  saveFinalistMarkDraft: async (
    token: string | undefined,
    applicationId: string,
    criterion: string,
    payload: { percentage?: number | null; note?: string | null }
  ): Promise<ApiFinalistCriterionMark> => {
    const { data } = await apiClient.put<ApiFinalistCriterionMark>(
      `/applications/${applicationId}/finalist-marks/${encodeURIComponent(criterion)}/draft`,
      payload,
      authConfig(token)
    );
    return data;
  },

  submitFinalistMark: async (
    token: string | undefined,
    applicationId: string,
    criterion: string,
    payload: {
      percentage: number;
      note: string;
      expected_evidence_revision?: number | null;
    }
  ): Promise<ApiFinalistCriterionMark> => {
    const { data } = await apiClient.post<ApiFinalistCriterionMark>(
      `/applications/${applicationId}/finalist-marks/${encodeURIComponent(criterion)}/submit`,
      payload,
      authConfig(token)
    );
    return data;
  },

  listFinalistMarkRevisions: async (
    token: string | undefined,
    applicationId: string,
    criterion: string
  ): Promise<ApiFinalistCriterionMarkRevision[]> => {
    const { data } = await apiClient.get<ApiFinalistCriterionMarkRevision[]>(
      `/applications/${applicationId}/finalist-marks/${encodeURIComponent(criterion)}/revisions`,
      authConfig(token)
    );
    return data;
  },

  updateFinalistMarkDraftById: async (
    token: string | undefined,
    markId: string,
    payload: { percentage?: number | null; note?: string | null }
  ): Promise<ApiFinalistCriterionMark> => {
    const { data } = await apiClient.put<ApiFinalistCriterionMark>(
      `/finalist-marks/${markId}/draft`,
      payload,
      authConfig(token)
    );
    return data;
  },

  submitFinalistMarkById: async (
    token: string | undefined,
    markId: string,
    payload: {
      percentage: number;
      note: string;
      expected_evidence_revision?: number | null;
    }
  ): Promise<ApiFinalistCriterionMark> => {
    const { data } = await apiClient.post<ApiFinalistCriterionMark>(
      `/finalist-marks/${markId}/submit`,
      payload,
      authConfig(token)
    );
    return data;
  },
};
