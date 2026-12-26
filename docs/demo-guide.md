# Demo guide

The backend seeds fictional Passenger A (seat 24, aisle), Passenger B (seat 28,
aisle), and Passenger C (seat 25, window) on the same bus journey. A and B
prefer window seats; C prefers aisle. Seat types and assignments are stored in
SQLite.

Demo seed passengers are disabled by default. To enable the anonymous
fictional-data mode in PowerShell, set `$env:SEATABLE_DEMO_MODE = "true"` before
starting the backend. The normal mode uses account registration and
authentication; demo-only endpoints are unavailable there.

The application demonstrates database-backed passenger registration/switching,
bus and train seat visualization, preference persistence, mutual matching,
notifications, history, and the complete seat exchange workflow. Acceptance
locks both seats and passengers; a conflicting pending request is rejected.
Either participant can cancel before final confirmation, while only the
original requester can confirm the atomic seat swap.

Demo reset is disabled after any account is registered, so use a fresh demo
database if you need to restore the initial A/B/C scenario. To demonstrate:

1. Reset sample data with the in-app demo reset confirmation.
2. Have A and B independently request C's seat 25.
3. Switch to C, inspect both requests, and accept A's request.
4. Verify both locks and B's automatically rejected request.
5. Confirm and verify A=25, C=24, B=28 and no duplicate assignments.
6. Repeat with cancellation before confirmation; verify locks release and seats
   stay unchanged.
