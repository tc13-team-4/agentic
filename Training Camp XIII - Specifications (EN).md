# Training Camp XIII — Specifications (EN)

**Cahier des Charges — English Version**

---

## Introduction — TC XIII Specifications

An internal audit at Doxa identified several challenges in the recruitment process. Information is scattered, decisions are poorly documented, and teams struggle to coordinate. Access to confidential candidate data is poorly controlled.

In light of these findings, Doxa wishes to redesign and digitize its recruitment process to improve its efficiency, reliability, and security, while making the work of its teams easier.

As a team of consultants, you are tasked with designing and implementing an IT solution that addresses these challenges, from the initial articulation of recruitment needs through to the HR department’s final decision.

---

## 01. Recruitment Process Flow

| Step | Description |
| :--- | :--- |
| **1. Identification of the Need** | The department head identifies a staffing need following a departure, the creation of a new position, or an increase in business activity. They specify the job responsibilities, the required skills, and the number of positions. They submit their request to the HR department. |
| **2. Review and Launch** | The HR Department reviews the request, consults with the manager if further details are needed, and then approves or denies the recruitment process. |
| **3. Defining the Profile** | The internal recruiter drafts the job posting based on the manager’s request, which has been approved by the HR department. |
| **4. Search Strategy and Distribution** | The internal recruiter proposes search methods tailored to the job profile. They may choose to post the job internally, on job boards, through professional networks, or through a specialized recruitment firm. The HR Department approves the strategy, and the recruiter implements it. |
| **5. Receiving Applications** | The recruiter receives, records, and files applications by job opening. Each application includes a resume and the documents requested in the job posting, such as a cover letter or copies of diplomas. |
| **6. Preliminary Screening** | The recruiter reviews the applications against the desired profile. They may seek the manager’s input. They decide which candidates advance to the evaluation stage and document the reasons for their selection. |
| **7. Candidate Evaluation** | The internal evaluator designates the operational evaluators and schedules the interviews. The candidate confirms the proposed time slot or requests an alternative date. The evaluators conduct the interviews and any tests or role-playing exercises. They record the results and their assessments on an evaluation form. |
| **8. Summary of Evaluations** | The recruiter compiles the reports, test results, and evaluations. They compare the candidates based on the job criteria and forward the information to the HR department. |
| **9. Final Decision** | The HR department and the manager review the applications. Both must approve the final decision, whether to select a candidate or to select no one. If additional evaluations are required, the recruiter forwards the results to the HR department and the manager. The process ends when the HR department records the decision approved by both parties. |

---

## 02. Key Players in the Recruitment Process

| Stakeholder | Role in the Process |
| :--- | :--- |
| **Human Resources Department (HRD)** | Reviews requests, authorizes or denies the launch of the recruitment process, approves the profile and search strategy, and makes the final decision. |
| **Department Head (Hiring Manager)** | Articulates the need, specifies the job responsibilities and required skills, participates in the review of selected candidates, and prepares the evaluation rubric. |
| **Internal Recruiter** | Prepares the job posting, proposes outreach channels, and implements the approved strategy. Receives and pre-screens applications, then forwards approved applications to HR and handles follow-up inquiries. |
| **Internal Evaluator (Evaluation Coordinator)** | Organizes the evaluations, assigns evaluators based on the skills to be assessed, and sets the interview schedule. |
| **Operational Assessors** | Conduct interviews, tests, or role-playing exercises. They evaluate each candidate according to the established criteria and document their observations. |
| **Candidate** | Responds to a job posting, submits their application materials, and participates in the interviews to which they are invited. |

---

## 03. Simplified Diagram of Doxa’s Recruitment Process

```mermaid
flowchart TD
    Start((Start)) --> Need["Manager: Express the need"]
    Need --> ReviewReq["HR Director: Review the request"]
    ReviewReq --> Approved{"HR Director: Approved?"}

    Approved -.->|"Ask for Clarification"| Need
    Approved -->|"No"| Rejected1(["Application rejected"])
    Approved -->|"Yes"| PrepareOffer["Recruiter: Prepare the offer"]

    PrepareOffer -->|"Resumes already received"| ReviewApps["Recruiter: Review applications"]
    ReviewApps --> ReviewResumes["Recruiter: Review the resumes"]
    ReviewResumes --> Shortlist{"Recruiter: Shortlist?"}

    Shortlist -->|"No"| Rejected2(["Application rejected"])
    Shortlist -->|"Yes"| Schedule["Internal Evaluator: Schedule the interview"]

    Schedule --> Evaluate["Evaluator: Evaluate the application"]
    Evaluate --> SendToHR["Recruiter: Send approved applications to HR"]
    SendToHR --> HRManagerReview["HR Director and Manager: Review the applications"]
    HRManagerReview --> Sufficient{"HR Director and manager: Is the application sufficient?"}

    Sufficient -.->|"No, request additional information"| Evaluate
    Sufficient -->|"Yes"| RecordDecision["HR Director: Record the decision"]
    RecordDecision --> EndApproved(["Decision approved by the HR Director and the manager"])
```

---

## 04. The Recruitment System to Be Implemented

Your system must support the nine stages of the recruitment process, from the manager’s request to the HR department’s final decision. At each stage, it must provide each stakeholder with access to the information necessary for their role, enable them to submit their work, and maintain a record of decisions.

Provide six distinct spaces for the manager, the HR department, the recruiter, the internal evaluator, the external evaluator, and the candidate.

Resumes are already available and linked to job postings. The external posting of job openings and the collection of applications are outside the scope of this project.

---

## 05. Where Stakeholders Need Help (Ideas for Innovation)

In addition to tracking the nine steps, choose at least one of the following scenarios and demonstrate how your system can assist the relevant stakeholder.

- **The manager submits a request.**
  They are looking for a “versatile developer.” How can you help them clarify the job responsibilities and distinguish between essential skills and those that can be acquired after hiring?
- **The recruiter is pre-screening applications.**
  They receive several hundred resumes for a single job posting. How can you help them select the relevant candidates?
- **The recruiter is rescheduling interviews.**
  An interviewer drops out, even though several candidates have already confirmed their time slots. How can you help the recruiter find new time slots that work for everyone?
- **The HR Director makes the final decision.**
  The manager and the evaluator have differing opinions on a candidate. How can you help the HR Director compare the evaluators’ comments and identify the points to verify before making a decision?

---

## 06. Expected Outcomes by Training Program

### UI/UX Design

- Design all the interfaces required for your solution to digitize the application processing workflow
- Plan for the various interface states and specific situations users may encounter (no results, incomplete application, scheduling conflict, change to a decision, etc.).
- Create an interactive prototype in Figma that allows users to explore the solution’s main features and illustrates the interactions between the various stakeholders and the artificial intelligence features.
- Organize the design using sections or pages to differentiate the interfaces for each user.
- Apply what you’ve learned in training, such as components, instances, variants, and states

### Frontend

- Develop the platform’s various areas based on the Figma mockups, using a modular architecture and reusable components.
- Dynamically adapt navigation, displayed information, and available actions based on the logged-in user’s role and the recruitment status.
- Implement business forms with their validation rules, conditional fields, and input error handling.
- Implement the search, filtering, sorting, and pagination mechanisms necessary for viewing and analyzing data.
- Handle communication with backend APIs, manage the application’s state, and update data in response to actions taken by various stakeholders.
- Ensure a responsive interface and handle loading states, errors, and cases where data is missing.

### Backend

- Design the data model that links requests, job postings, applications, interviews, evaluations, and decisions.
- Manage authentication and verify each user’s permissions for files and requested actions.
- Implement the rules for progressing from one stage to the next. Record decisions, their authors, and their dates.
- Ensure the storage, search, and retrieval of documents. Provide the Frontend and Agent-Based AI teams with the APIs necessary for their functionality.

### Agent-Based AI

Your mission is to develop an AI assistant that supports the internal recruiter, the internal evaluator, and the operational evaluators in their various tasks. The assistant must adapt its behavior to the responsibilities and access rights of each stakeholder.

1. **Build a RAG system.** Enable the various stakeholders to query the documents at their disposal to obtain relevant and well-reasoned answers.
   - *Example:* A recruiter is looking for candidates who have previously worked on data analysis projects in the banking sector. The assistant identifies the relevant resumes and highlights the pertinent passages.
2. **Automate existing actions with a chatbot.** Enable users to perform actions already available in the system interface using natural language. The assistant gathers the necessary information and requests confirmation before executing an action that modifies data.
   - *Example:* An operational evaluator withdraws from a project. The internal evaluator asks the assistant to reschedule the affected interviews.
3. **Implement agent orchestration.** Allow the assistant to handle a request requiring multiple operations, select the appropriate tools or agents, and adapt the remaining steps of the process based on the results obtained
   - *Example:* The internal evaluator asks the assistant to schedule interviews with the shortlisted candidates. The assistant identifies the skills to be assessed, finds qualified evaluators, checks their availability, and proposes a schedule. If an evaluator is unavailable, the assistant finds an alternative before submitting the proposal for approval; once approved, the assistant provides the operational evaluator with questions to ask during the interviews.

You are free to choose the architecture of your solution and to propose other features that could make these stakeholders’ work easier.

---

## Now It's Your Turn!

Doxa has opened its doors to you. You now understand its recruitment process, the challenges faced by its teams, and the expectations of its various stakeholders.

It’s up to you to pool your skills to design and build the system that best meets Doxa’s needs!

The countdown starts now. May the best project win!
