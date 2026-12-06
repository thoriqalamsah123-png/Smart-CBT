# Security Specification — SMART CBT

## 1. Data Invariants
1. **Strict RBAC & Non-Self-Escalation**: A user document (`users/{uid}`) cannot be created or updated with `role` set to `super_admin`, `admin`, `guru`, or `pengawas` by a non-admin user. Self-registration creates `role: 'peserta'` only. Only `super_admin` (including the bootstrapped verified project owner) can assign `super_admin` or `admin` roles.
2. **Answer Key Isolation**: Answer keys, scoring rubrics, and explanations (`questions/*`, `exam_secrets/*`) are strictly isolated from `peserta` and `pengawas` roles. Students only read sanitized `exam_papers/{examId}` documents during active exams.
3. **Post-Submit Solution Gate**: `practice_solutions/{examId}` is only readable by a student if their `exam_sessions/{examId}_{uid}` document exists and has `status` in `['submitted', 'graded']`.
4. **Immutable Exam Submission & Score Protection**: Once `exam_sessions/{sessionId}` reaches `'submitted'` or `'graded'`, the student cannot modify `exam_sessions/{sessionId}` or `exam_answers/{sessionId}`. Students can never create or update `exam_results/*` or modify `extraMinutes`.
5. **PII & Lookup Protection**: `users/*` list queries are restricted to staff roles (`super_admin`, `admin`, `guru`, `pengawas`). `account_lookup/*` allows single-document `get` by exact identifier only, blocking `list` enumeration.
6. **Temporal & ID Integrity**: Every document ID validated on single-document operations matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), and `createdAt`/`updatedAt` fields must match `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Privilege Escalation on Create**: Student creates `users/{uid}` with `{ "role": "super_admin", "status": "active" }` -> `PERMISSION_DENIED`.
2. **Role Mutation on Update**: Student updates their own `users/{uid}` changing `role` from `"peserta"` to `"guru"` -> `PERMISSION_DENIED`.
3. **Shadow Ghost Field Injection**: User writes `{ "title": "Exam", "isAdminBypass": true }` to `exams/{examId}` -> `PERMISSION_DENIED` (`hasOnly` check).
4. **Answer Key Scraping**: Student calls `getDoc(doc(db, 'exam_secrets', examId))` or `getDocs(collection(db, 'questions'))` -> `PERMISSION_DENIED`.
5. **Premature Practice Solution Read**: Student calls `getDoc(doc(db, 'practice_solutions', examId))` while `exam_sessions/{examId}_{uid}.status == 'in_progress'` -> `PERMISSION_DENIED`.
6. **Post-Submit Answer Tampering**: Student updates `exam_answers/{sessionId}` after `exam_sessions/{sessionId}.status == 'submitted'` -> `PERMISSION_DENIED`.
7. **Client Timer Manipulation**: Student updates `exam_sessions/{sessionId}` with `{ "startedAt": futureTime, "extraMinutes": 999 }` -> `PERMISSION_DENIED`.
8. **Score Forgery**: Student writes `exam_results/{examId}_{uid}` with `{ "totalScore": 100, "passed": true }` -> `PERMISSION_DENIED`.
9. **Proctor Key/Score Tampering**: Pengawas attempts to update `exam_secrets/{examId}` or `exam_results/{resultId}` -> `PERMISSION_DENIED`.
10. **Unverified Email Spoofing**: Unverified account (`email_verified: false`) attempts privileged write -> `PERMISSION_DENIED`.
11. **Account Lookup Enumeration**: Unauthenticated caller runs `getDocs(collection(db, 'account_lookup'))` -> `PERMISSION_DENIED`.
12. **Resource Poisoning / Oversized ID**: Caller creates document with 500-char invalid ID `../bad$id` or >1MB payload -> `PERMISSION_DENIED`.
