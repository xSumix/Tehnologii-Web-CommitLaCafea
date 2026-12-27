# Testing Strategy and Results

## 1. Testing Approach

The backend testing strategy combines unit tests and integration tests to verify business rules, API behavior, persistence and security restrictions.

The project uses the Node.js built-in Test Runner, Supertest and c8.

## 2. Unit Tests

Unit tests verify isolated business logic without requiring HTTP requests.

The tested areas include:
- Input validation.
- Workflow state transitions.
- Review decision rules.
- Required reasons for rejection and clarification requests.

Test files:
- `validators.unit.test.js`
- `workflow.unit.test.js`

## 3. Integration Tests

Integration tests verify the interaction between API routes, authentication middleware, business services and the SQLite database.

The tested areas include:
- Authentication and authorization.
- Request ownership restrictions.
- Reviewer assignment and stage restrictions.
- Audit log access.
- Audit record immutability.
- Database-level constraints and triggers.

Test files:
- `audit.integration.test.js`
- `security.integration.test.js`

## 4. Test Execution

Run the backend tests from the `backend` directory:

```bash
npm test
```

Generate the coverage report using:

```bash
npm run test:coverage
```

## 5. Recorded Test Results

The latest recorded test execution completed successfully:

- Total tests: 32
- Passed: 32
- Failed: 0

### Code Coverage

| Metric | Result | Required |
|---|---:|---:|
| Statements | 74.56% | 70% |
| Branches | 86.85% | 60% |
| Functions | 81.42% | 70% |
| Lines | 74.56% | 70% |

All configured global coverage thresholds were satisfied.

## 6. Security Testing

Security integration tests verify:
- Invalid token rejection.
- Prevention of cross-user request access.
- Prevention of cross-user request modification.
- Reviewer assignment restrictions.
- Reviewer stage restrictions.
- Applicant restrictions on administrative reports.

Audit integration tests verify that audit records cannot be modified or deleted, including through direct SQL operations.

## 7. Remaining Validation Activities

The following activities remain for the final validation stage:

- End-to-end testing of complete user workflows.
- OWASP ZAP security assessment and report.
- Load testing at three different levels.
- Analysis of response time percentiles (p50 and p95).
- Documentation of security findings and remediation.

## 8. Conclusion

The backend currently has passing unit and integration tests, with all configured global code coverage thresholds satisfied. Additional end-to-end, security scanning and capacity testing will complete the final validation stage.