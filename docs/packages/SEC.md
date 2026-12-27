# SEC – Security Package

## 1. Objective

The SEC package focuses on application security, authentication, authorization and protection against unauthorized access to administrative requests and resources.

## 2. Security Mechanisms

The backend implements the following security controls:

- Password hashing using bcrypt.
- JWT-based authentication.
- Role-based access control for APPLICANT, REVIEWER and ADMIN.
- Object-level authorization for administrative requests.
- Validation of incoming request data.
- Login rate limiting.
- Helmet security headers.
- Restricted CORS configuration.
- Protection against unauthorized review decisions.
- Database constraints and triggers for critical business rules.

## 3. Verification Scenarios

### SEC-01 – Invalid authentication token

**Action:** Send a request to `GET /api/requests` with an invalid authentication token.

**Expected result:** HTTP 401 Unauthorized.

**Automated result:** Passed.

### SEC-02 – Cross-user request access (IDOR)

**Action:** Authenticate as the first applicant and attempt to access a request belonging to the second applicant.

**Expected result:** HTTP 404 Not Found, preventing unauthorized access to another applicant's request.

**Manual result:** Access was denied.

### SEC-03 – Cross-user request modification

**Action:** Authenticate as the first applicant and attempt to modify a request belonging to the second applicant.

**Expected result:** HTTP 404 Not Found.

**Manual result:** The unauthorized modification was rejected.

### SEC-04 – Reviewer authorization

**Action:** Attempt to submit a decision for a request that has not been assigned to the reviewer.

**Expected result:** HTTP 403 Forbidden with the `NOT_ASSIGNED` error code.

**Automated result:** Passed.

### SEC-05 – Reviewer stage authorization

**Action:** Attempt to submit a decision outside the reviewer's assigned stage.

**Expected result:** HTTP 403 Forbidden with the `STAGE_MISMATCH` error code.

**Automated result:** Passed.

### SEC-06 – Applicant access to administrative reports

**Action:** Authenticate as an applicant and attempt to access administrative reports.

**Expected result:** HTTP 403 Forbidden.

**Automated result:** Passed.

## 4. Automated Test Results

The security integration tests cover:
- Invalid authentication tokens.
- Cross-user request access.
- Cross-user request modification.
- Reviewer assignment restrictions.
- Reviewer stage restrictions.
- Applicant access to administrative reports.

All 6 tests in `security.integration.test.js` passed.

## 5. OWASP ZAP Assessment

The OWASP ZAP security assessment is planned as a separate verification activity.

The final ZAP report, identified findings, remediation actions and regression verification will be documented after the assessment has been performed.

## 6. Evidence

Screenshots documenting the cross-user access and modification denial scenarios are retained as project demonstration evidence.

## 7. Conclusion

The SEC package implements authentication, role-based authorization and object-level access restrictions. Automated integration tests and manual demonstrations confirm that the tested unauthorized operations are rejected.