# Concurrency test: bulk approval against submissions

Managers bulk-approve while employees submit and resubmit. The test checks three things:

1. Status transitions stay valid: an approved month cannot be resubmitted, and a rejected one can.
2. Each employee has at most one approval per month, however many managers act at once.
3. An approved month cannot be edited.

The store (`tools/concurrency/store.mjs`) is in memory. It yields before each write so concurrent calls interleave. It is a model of the check, not the database: the real lock lives in the platform, and this test guards the rule the code relies on.
