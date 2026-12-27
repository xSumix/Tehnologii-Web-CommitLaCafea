# AUD – Audit Trail Package

## 1. Objective

The AUD package provides an immutable audit trail for administrative requests. It records relevant actions performed by users and allows administrators to reconstruct the history of a request.

## 2. Recorded Information

Each audit event contains:
- Request identifier.
- Actor identifier and role.
- Action performed.
- Operation outcome.
- Previous and new request state, when applicable.
- Additional metadata.
- Event timestamp.

## 3. Access Control

- Only authenticated administrators can access the audit log endpoint.
- Applicants cannot access the audit logs.
- Audit records cannot be modified or deleted through the application.
- Database-level triggers prevent direct SQL updates and deletions of audit records.

## 4. Verification Scenarios

### AUD-01 – Administrator access

**Action:** Authenticate as an administrator and send a GET request to `/api/audit-logs`.

**Expected result:** HTTP 200 and a paginated list of audit events.

**Observed result:** Successful. The endpoint returned audit records, including actor information, actions, timestamps and state transitions.

### AUD-02 – Prevent audit modification

**Action:** Attempt to update an existing audit record using Sequelize.

**Expected result:** The operation is rejected.

**Observed result:** The application blocked the modification.

### AUD-03 – Prevent audit deletion

**Action:** Attempt to delete an existing audit record using Sequelize.

**Expected result:** The operation is rejected.

**Observed result:** The application blocked the deletion.

### AUD-04 – Direct database protection

**Action:** Automated integration tests attempt direct SQL UPDATE and DELETE operations on audit records.

**Expected result:** Database triggers reject both operations.

**Observed result:** Both integration tests passed.

## 5. Automated Test Results

The audit integration tests cover:
- Prevention of audit record updates.
- Prevention of audit record deletions.
- Database-level immutability.
- Unauthorized access to audit logs.
- Administrator access to audit logs.

All 7 tests in `audit.integration.test.js` passed.

## 6. Evidence

Screenshots documenting the administrator audit view and blocked modification/deletion attempts are retained as project demonstration evidence.

## 7. Conclusion

The AUD package provides an append-only audit trail, role-restricted access and database-level protection against modification or deletion of audit records.