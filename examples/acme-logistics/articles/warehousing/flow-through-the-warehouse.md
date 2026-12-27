---
title: How goods flow through a warehouse
about:
  - warehouse-process
  - warehousing
summary: The steps from the dock door in to the dock door out, and the shortcut a cross-dock takes.
---
# How goods flow through a warehouse

Every [[warehouse]] runs the same chain of processes. Goods come in at receiving and leave at
dispatch; in between, they are stored and later picked and packed for an order.

```mermaid
flowchart LR
  R[Receiving] --> PA[Put-away] --> S[(Storage)] --> PI[Picking] --> PK[Packing] --> D[Dispatch]
  R -. cross-dock .-> D
```

1. **[[receiving|Receiving]]**: check the goods against the order and the delivery note [@sop-dock, step 3].
2. **[[put-away|Put-away]]**: move them to a [[storage-location]], such as a [[pallet-rack-location]].
3. **[[picking|Picking]]**: collect what an order needs.
4. **[[packing|Packing]]**: pack it into shipping units.
5. **[[dispatch|Dispatch]]**: hand the shipping units to a carrier.

> [!note] A shortcut
> At a [[cross-dock]], incoming goods go straight from receiving to dispatch, with little or no
> storage. There is no put-away and no picking from stock.

Each step has its own term, so that reports can say where time is lost: a long time between receiving
and put-away is a different problem from slow picking [@night-shift-venlo].
