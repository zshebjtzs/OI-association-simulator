# Provincial organization and exam-site network

## Responsibility model

The regional network is stored separately from the generic resource-pool ledger. It models who coordinates a province and which long-lived host institutions can deliver an exam.

- **Provincial organization:** province ID/name, commissioner name and appointment timestamp, active status.
- **Exam site:** province, city ID/name, host school, supported contest stages, declared workstation capacity, network/equipment reliability records, active/suspended status.
- **Site operations:** explicit operational condition, current available capacity, field-staffing readiness assessment, note and last update timestamp. Declared capacity and currently available capacity are separate values.
- **Site partnership:** optional formal relationship with active/paused state and established/updated timestamps. No partnership is represented as `unconfirmed`, not as a fabricated active agreement.
- **Operation history:** append-only records for operational assessments and partnership changes.
- **Contest assignment:** contest instance, site, province and commissioner snapshot, city and host-school snapshot, supported stage, expected participants allocated to that region, allocated workstation capacity, declared-capacity/reliability snapshots, current available-capacity/condition/staffing/partnership snapshots, primary/additional role and assignment timestamp.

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

- Each assignment has a non-negative integer regional participant forecast and a positive integer capacity not exceeding both the site's declared capacity and current available capacity. The forecasted participant count cannot exceed the site's allocated capacity.
- Across all sites assigned to a contest, regional participant forecasts must sum to the contest's frozen expected participant count. This records the player's geography/scale distribution; actual participant count remains governed by the existing global demand model.
- Assignments across contests are checked against the same site's current available capacity in the same scheduled month.
- A suspended operational condition, explicit staffing shortfall, or paused formal partnership blocks new assignment. An unassessed site and an unconfirmed partnership remain visible and are not silently treated as proven readiness or an existing agreement.
- Operation and partnership changes are blocked while a planned contest uses the site; the player must revise the plan first. This keeps all planned assignment snapshots internally consistent.
- A planned assignment freezes the site/province details, available capacity, operational condition, staffing-readiness assessment and partnership state used for that contest. Those records cannot be edited while a planned contest depends on them. Once executed, the snapshot remains historical evidence.
- The total allocated capacity must cover the contest's frozen maximum demand (expectedParticipants + maxDeviation) before normal execution.
- A missing or insufficient site plan produces exam-sites-not-ready and the existing not-held result. It is checked before participation sampling and risk RNG.
- Successful and unsuccessful reports retain site allocation facts. Network/equipment reliability remain evidence fields only; no unvalidated probability/quality formula is introduced.

## Persistence

SaveFile v27 introduced resources.regional. M3.13 advanced the overall save schema to v28 for participant province snapshots and provincial-selection registration provenance. M3.15 advanced it to v29 for national-team workflow records. M3.16 advances it to v30 with per-site operational profiles, partnership state and frozen assignment readiness fields. Migration v29 → v30 marks existing sites `unassessed`, preserves their prior declared-capacity snapshots as the initial available-capacity baseline, and adds no historical partnership or operation records. M3.17 advances it to v31 with optional exam-site scope on personnel assignments and explicit per-site service-unit targets. Migration v30 → v31 keeps historical assignments contest-wide and sets historical site targets to zero without inventing staff locations. M3.18 advances it to v32 with explicit equipment/venue resource pool allocations, site-scoped contest reservations, allocation change history, per-site resource targets and maintenance cost attribution snapshots. Migration v31 → v32 adds no historical site mappings, maps legacy reservations to global scope and initializes per-site resource targets to zero.

## Site-level personnel coverage (M3.17)

Personnel assignments can be contest-wide (`examSiteId = null`) or tied to one of the contest's assigned exam sites. A site assignment has a player-configured required service-unit target; only personnel assignments explicitly linked to that site count toward its coverage. The same person's monthly service capacity is still shared across every contest, role and site. A site allocation cannot be removed while site-specific staffing remains attached. The staffing-readiness assessment remains a separate manual operational signal; it is not a substitute for actual staff assignments.

## Site equipment and venue resources (M3.18)\n\nEquipment/venue resource pools may partition abstract capacity units among multiple exam sites. The sum of site allocations cannot exceed the pool's configured capacity for current/future months. Contest reservations may be global (`examSiteId = null`) or linked to a site assignment; site reservations consume that site's allocation and global reservations consume only the unallocated public share. The same reservation units count toward the original contest-wide resource coverage, avoiding duplicate resource accounting. Monthly maintenance still produces one pool-level finance transaction. The assessment stores site-level cost attribution snapshots as a subset of the same pool bill; unallocated capacity remains public pool overhead. Maintenance capacity reduction is still a global factor, so the UI must not present it as independent site maintenance. Site resource units are abstract and never converted to workstation or participant counts.\n\n## Explicitly deferred

Real geographic datasets, map/GIS support, automatic geographic clustering and site optimization are not implemented. The current staffing-readiness value is an explicit management assessment, not an automatic derivation from personnel reservations; site-level proctor assignment is not modeled. No automatic monthly wear/depreciation or random failure probability is introduced: operational changes are recorded explicitly until site-specific maintenance resources can be mapped without double-counting the existing resource ledger. Reliability values remain evidence fields, not calibrated outcome formulas.


## M3.14 national event stages

NOI formal and NOI summer-camp experience events each have their own contest instance and regional site plan, even though they run in the same July window and share one problem-setting project. Site assignments remain instance-scoped: a site must explicitly support the matching `noi` or `noi-summer-camp` stage, and capacity/physical-resource conflicts are evaluated independently across both simultaneous plans. Common non-site resource reservations are shared through the paired instances' common problem-setting project; this does not merge their regional assignments or postmortem reports.
