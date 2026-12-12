# Provincial organization and exam-site network

## Responsibility model

The regional network is stored separately from the generic resource-pool ledger. It models who coordinates a province and which long-lived host institutions can deliver an exam.

- **Provincial organization:** province ID/name, commissioner name and appointment timestamp, active status.
- **Exam site:** province, city ID/name, host school, supported contest stages, declared workstation capacity, network/equipment reliability records, active/suspended status.
- **Contest assignment:** contest instance, site, province and commissioner snapshot, city and host-school snapshot, supported stage, expected participants allocated to that region, allocated workstation capacity, site-capacity/reliability snapshots, primary/additional role and assignment timestamp.

A provincial commissioner and a host school are deliberately separate entities. Replacing a host school does not remove the provincial organization.

## Stage allocation

| Stage | Allocation rule |
|---|---|
| CSP-J/S preliminary | Multiple city sites may be assigned; J and S can reuse a site record but maintain separate contest allocations. |
| CSP-J/S semifinal | One or more concentration sites may be assigned within each participating province. |
| NOIP | Each participating province has exactly one primary site; additional sites are permitted. |
| NOI formal | National contest stage; sites are allocated independently from the summer-camp experience event. |
| NOI summer camp | National experience-event stage; sites are allocated independently from the formal NOI event. |
| Provincial selection | Each province-scoped instance can use only sites belonging to its own province; its site allocation is independent from every other province's instance. |

Every participating province must have exactly one primary site. The player chooses which provinces participate; the simulator does not fabricate a nationwide province list or force every province to host a site.

## Capacity and execution

- Each assignment has a non-negative integer regional participant forecast and a positive integer capacity not exceeding the site's declared workstation capacity. The forecasted participant count cannot exceed the site's allocated capacity.
- Across all sites assigned to a contest, regional participant forecasts must sum to the contest's frozen expected participant count. This records the player's geography/scale distribution; actual participant count remains governed by the existing global demand model.
- Assignments across contests are checked against the same site's capacity in the same scheduled month.
- A planned assignment freezes the site/province details used for that contest. Those records cannot be edited while a planned contest depends on them.
- The total allocated capacity must cover the contest's frozen maximum demand (expectedParticipants + maxDeviation) before normal execution.
- A missing or insufficient site plan produces exam-sites-not-ready and the existing not-held result. It is checked before participation sampling and risk RNG.
- Successful and unsuccessful reports retain site allocation facts. Network/equipment reliability remain evidence fields only; no unvalidated probability/quality formula is introduced.

## Persistence

SaveFile v27 introduced resources.regional with empty provinces, examSites, and contestAssignments arrays. M3.13 advanced the overall save schema to v28 for participant province snapshots and provincial-selection registration provenance. M3.15 advances it to v29 for national-team workflow records; v28 → v29 adds an empty national-team cycle list. No historical province, registration, candidate, training or IOI result is inferred.

## Explicitly deferred

Real geographic datasets, map/GIS support, automatic geographic clustering and site optimization are not implemented. Venue condition, proctor quantity/quality, site experience growth, formal cooperation relationship management, real-world operational costs/procurement, and region-specific quotas/rankings remain future work. The current reliability values are manually maintained evidence fields, not calibrated outcome formulas.


## M3.14 national event stages

NOI formal and NOI summer-camp experience events each have their own contest instance and regional site plan, even though they run in the same July window and share one problem-setting project. Site assignments remain instance-scoped: a site must explicitly support the matching `noi` or `noi-summer-camp` stage, and capacity/physical-resource conflicts are evaluated independently across both simultaneous plans. Common non-site resource reservations are shared through the paired instances' common problem-setting project; this does not merge their regional assignments or postmortem reports.
