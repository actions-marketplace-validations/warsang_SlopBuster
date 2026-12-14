# Chaos lane

## Pick the dependency, and the moment

The interesting moment is not startup. It is between the check and the use:

- the connection is closed after the health check and before the query
- the file is removed after the path is read and before the write
- the token expires between the read and the commit

## Write the expectation as a sentence first

"Every retry is bounded to three attempts and then the request fails with a 503, within two seconds." That
sentence is testable. "The system degrades gracefully" is not.

## Make the fault loud

A fault that can be mistaken for normal behaviour teaches nothing. Prefer the one that would cause the
obvious failure if unhandled, so a passing test means something handled it.

## Prove the assertion

Remove the fault, run again, and confirm the assertion fails. A chaos test that passes without chaos is
asserting the absence of a fault that is not there.

## Boundary

Write down what you did not remove. "Database down, not slow" is the kind of sentence a reviewer needs,
because a slow dependency finds different bugs than a missing one.
