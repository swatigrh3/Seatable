# Seat matching

## Implementation contract

`backend/services/matching.py` implements `find_matches` and
`find_matches_in_connection` using parameterized SQLite queries. The API returns
only candidates that pass every eligibility check:

- Same transport type, journey number, travel date, and supported route segment.
- Both passengers are willing to exchange and neither is already exchange-locked
  or committed to a completed exchange for the journey.
- The match is not the requesting passenger; both assignments and both seats
  belong to the same journey and neither seat is locked.
- For the first version, require identical boarding/destination segments. Do not
  permit partial overlaps until segment-safe allocation is separately designed.
- Both primary and any accessibility preferences must match the proposed seat.
- Existing pending or accepted requests for the same passenger pair are excluded.

Use an explainable score (maximum 100): 40 points for the requester's preferred
seat matching the target, 30 for the other passenger's preference matching the
offered seat, 20 for journey compatibility, and up to 10 for secondary
preferences (5 points for each passenger whose secondary preference matches).
The primary criteria are eligibility requirements, so returned matches receive
their 40, 30, and 20 points. Return the component scores, total, and
human-readable reasons; validate the final total is in the range 0-100.

For `Front`, `Middle`, and `Rear`, seat position is calculated from the complete
ordered seat catalog for the journey, not just currently occupied seats. Other
preference values are compared to the seat type. The service returns the other
passenger's seat information needed by the seat-exchange interface; account
ownership is still enforced for the requesting passenger at the API boundary.

## Response shape

```json
{
  "passenger_id": "passenger-c",
  "journey_id": "journey-demo",
  "seat_id": "seat-25",
  "seat_number": 25,
  "seat_type": "Window",
  "compatibility": 90,
  "category": "Strong match",
  "reasons": ["Your preferred window seat matches seat 25", "Same journey and route"],
  "available": true,
  "score_components": {
    "requester_preference": 40,
    "candidate_preference": 30,
    "journey_compatibility": 20,
    "secondary_preferences": 0
  }
}
```

`POST /api/requests` reruns matching inside its write transaction and derives the
offered seat from the authenticated sender's current assignment. The receiver
and requested seat in the request body are validated against that result; they
are never trusted as assignment data.

## Tests

`backend/tests/test_exchange_services.py` covers the seeded mutual match and
score, unwilling passengers, route mismatches, locked and completed participants,
and passengers without assignments. API workflow cases verify that seat
ownership and preference eligibility are rechecked when creating requests.
