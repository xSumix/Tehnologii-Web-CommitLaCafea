# System Architecture

## 1. Overview

The application is a full-stack web system for managing administrative approval and compliance workflows.

The architecture separates the frontend, backend, persistence layer and external compliance verification service.

## 2. Technology Stack

### Backend
- Node.js (ES modules).
- Express.js for REST API endpoints.
- Sequelize ORM.
- SQLite relational database.
- bcryptjs for password hashing.
- JWT for authentication.
- Helmet and express-rate-limit for security controls.
- Supertest and Node.js Test Runner for automated testing.
- c8 for code coverage measurement.

### Frontend
- React.
- Vite.
- JavaScript.

## 3. Main Components

### Frontend

The React application provides the user interface for interacting with the administrative approval system.

### Backend API

The Express application exposes REST endpoints for:
- Authentication and user identity.
- Administrative request management.
- Reviewer assignment and decisions.
- Audit log access.
- Administrative reports.
- Simulated external compliance verification.

### Persistence Layer

Sequelize manages the relational database and the following main entities:

- `User`
- `Request`
- `Attachment`
- `ReviewDecision`
- `AuditLog`

Relationships connect applicants, reviewers, requests, decisions and audit events.

### External Compliance Service

The application integrates with a simulated compliance verification service. The integration supports successful verification and service failure scenarios.

## 4. Authentication and Authorization

Users authenticate using email and password. Passwords are stored as bcrypt hashes.

After successful authentication, the backend issues a JWT token. Protected routes validate the token and enforce role-based permissions.

The application defines three roles:

- `APPLICANT`
- `REVIEWER`
- `ADMIN`

Authorization is enforced on the server, including restrictions based on request ownership, reviewer assignment and review stage.

## 5. Business Workflow

The request lifecycle includes the following states:

- `DRAFT`
- `SUBMITTED`
- `IN_REVIEW`
- `NEEDS_INFO`
- `APPROVED`
- `REJECTED`

Requests pass through two sequential review stages. Administrators assign reviewers, reviewers record decisions, and applicants can provide additional information when requested.

Final approval includes compliance verification.

## 6. Audit and Security Architecture

The AUD package records important operations in an append-only audit log.

Audit events are persisted transactionally with relevant business operations. Application hooks and SQLite triggers protect audit records against modification and deletion.

The SEC package enforces authentication, role-based authorization, object-level access restrictions, input validation, security headers and login rate limiting.

## 7. Testing Architecture

The backend uses:
- Unit tests for validation and workflow rules.
- Integration tests for API behavior, persistence and authorization.
- c8 for coverage reporting.
- Supertest for HTTP endpoint testing.

End-to-end testing and OWASP ZAP assessment are planned for the subsequent integration and validation stage.