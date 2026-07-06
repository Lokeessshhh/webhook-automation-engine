# Debales AI · Async Webhook Automation Engine

A highly reliable, multi-tenant, asynchronous webhook ingestion and automation engine built with **NestJS**, **BullMQ** (with Redis), and **MongoDB**.

---

## Features

1. **Reliable Ingestion & Fast Acknowledgment**: Webhooks are acknowledged fast (200 OK) with all processing offloaded to a background queue.
2. **Two-Tier Idempotency (Exact-Once Processing)**:
   - **Tier 1 (Fast Redis Lock)**: Uses Redis `SET NX` with a 24-hour expiration for immediate duplicate rejection.
   - **Tier 2 (Durable MongoDB Constraint)**: Uses a Mongoose compound unique index on `(tenantId, externalEventId)` to prevent duplicate writes even if Redis evicts keys.
3. **Multi-Tenant Isolation**: Enforced at the database level and server-side REST API using a NestJS `TenantGuard` that authenticates incoming `X-Tenant-ID` headers.
4. **Worker Crash & Restart Recovery**: If a worker crashes mid-job and is retried, it checks the database-backed `JobRun` document and skips actions that already succeeded.
5. **Visibility & Manual Replays**: The dashboard lists execution runs and enables manual replays of failed automation jobs from the failing step.
6. **Programmatic DB Setup**: Starts a local `mongodb-memory-server` using local storage (`.mongodb-data`) automatically. No manual MongoDB setup required!

---

## Setup & Running

### Prerequisites
- **Node.js** v24+ and **npm** installed.
- **Redis** running on `localhost:6379`.
  > [!TIP]
  > We have already installed and booted Redis locally on your Windows machine during planning. It is active on port `6379`.

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Backend Server
```bash
npm run start:dev
```
This command spins up the NestJS app and programmatically starts a persistent local MongoDB instance in the `.mongodb-data` folder. You will see:
```text
>>> [MongoDB] Programmatic MongoDB Server started at: mongodb://127.0.0.1:xxxxx/debales
>>> [Server] Debales Webhook Engine running on: http://localhost:3000
>>> [Server] Admin Dashboard available at: http://localhost:3000/dashboard
```

### 3. Open the Dashboard
Navigate to [http://localhost:3000/dashboard](http://localhost:3000/dashboard) in your browser.
- **Tenant Switcher**: Switch between **Tenant A (Acme Corp)** and **Tenant B (Globex Corp)** to observe strict isolation.
- **Rules list**: Lists active automation rules.
- **Simulation forms**: Send Shopify or Custom webhooks with signature calculations handled automatically via Web Crypto.
- **Execution Log**: Track real-time worker runs and failure states.

---

## Data Models

We use **Mongoose** for modeling the multi-tenant data structures:

### 1. Tenant (`Tenant`)
Represents a corporate customer context. Stores security secrets.
- `name`: string
- `shopifySecret`: string (used to verify Shopify HMAC signatures)
- `customSecret`: string (used to verify custom HMAC signatures)

### 2. WebhookEvent (`WebhookEvent`)
Durable log of all received webhooks.
- `tenantId`: ObjectId (references Tenant)
- `externalEventId`: string (Shopify webhook ID, Stripe event ID, or Custom key)
- `source`: string (`'shopify'`, `'stripe'`, `'custom'`)
- `eventType`: string (`'orders/create'`, `'payment.failed'`)
- `payload`: Object (raw JSON)
- `status`: `'received' | 'queued' | 'processing' | 'processed' | 'failed'`
- **Idempotency Index**: Compound unique index on `(tenantId, externalEventId)`.

### 3. Rule (`Rule`)
Tenant configurations defining matching criteria and sequential actions.
- `tenantId`: ObjectId (references Tenant)
- `name`: string
- `source`: string
- `eventType`: string
- `conditions`: Array of `{ field: string, operator: 'equals' | 'greater_than' | 'less_than' | 'contains', value: any }`
- `actions`: Array of:
  - `{ type: 'webhook', config: { url: string } }`
  - `{ type: 'slack', config: { channel: string, messageTemplate: string, simulateFailure?: boolean } }` (Simulated slack action stub)

### 4. JobRun (`JobRun`)
Tracks the execution trace of a rule against a webhook event.
- `tenantId`: ObjectId
- `eventId`: ObjectId (references WebhookEvent)
- `ruleId`: ObjectId (references Rule)
- `status`: `'running' | 'success' | 'failed'`
- `actionStates`: Array of `{ actionIndex: number, status: 'success' | 'failed' | 'pending' | 'running', error?: string, result?: any }`
- `error`: string (overall job error details)

---

## Queue & Reliability Design

- **Queue Engine**: BullMQ with a local Redis client manages the `webhook-processing` queue.
- **Job ID Deduplication**: We push jobs with a deterministic job ID: `webhook:<tenantId>:<externalEventId>`. BullMQ discards duplicates if a job with the exact same ID is active or waiting.
- **Failure Handling**:
  - Outbound webhook HTTP requests have a **5-second timeout**.
  - If a connection fails, the action state is marked as `failed`, stopping subsequent actions in that rule, and the job transitions to `failed` state.
- **Worker Crash Recovery**:
  - When the worker picks up a job (either during a queue retry or after a crash restart), it checks for an existing `JobRun` document.
  - It iterates over the rule actions. If an action's state in `JobRun.actionStates` is already `success`, it **skips** executing it, avoiding double-execution of side effects.
  - Only `pending` or `failed` actions are executed.

---

## How to Simulate Webhooks & Test Recovery

### Option A: Using the Browser Dashboard (Recommended)
1. Open the [Dashboard](http://localhost:3000/dashboard).
2. Create a rule (e.g. for Shopify `orders/create`, with condition `total_price` `greater_than` `500`, and a Slack action).
3. Under **Simulate Inbound Webhooks**:
   - Set **Total Price** to `600` and click **Send Shopify Webhook**. The job succeeds and logs.
   - Click it again immediately. The dashboard logs show the second event is **deduplicated at the Redis layer** and ignored.
   - Set **Total Price** to `400`. The webhook is ingested, but the queue processor completes with status `no_rules` since it doesn't match the condition.

### Option B: Cross-Platform Node.js Test Script
In a new terminal window, run:
```bash
node scratch/simulate-webhook.js
```
This script queries the running server for active tenant credentials, signs Shopify and Custom JSON payloads, sends them, and verifies that immediate duplicates are rejected.

### Option C: Unix/macOS curl commands
To send a Custom Webhook manually acting as Tenant A:
1. Fetch your Tenant ID from the dashboard or query:
   ```bash
   curl http://localhost:3000/api/admin/tenants
   ```
2. Replace `<TENANT_ID>` and send a webhook signed with the default custom secret (`custom-secret-key-123`):
   ```bash
   # Calculate HMAC Hex: echo -n '{"amount":250}' | openssl dgst -sha256 -hmac "custom-secret-key-123"
   # Yields signature: 0a69a473854eb44747eb5984ba03e0591e1d0f576e271eb5b25fe44d47d4e339
   
   curl -X POST http://localhost:3000/api/webhooks/<TENANT_ID>/custom \
     -H "Content-Type: application/json" \
     -H "X-Idempotency-Key: manual_key_001" \
     -H "X-Event-Type: payment.failed" \
     -H "X-Debales-Signature: 0a69a473854eb44747eb5984ba03e0591e1d0f576e271eb5b25fe44d47d4e339" \
     -d '{"amount":250}'
   ```

### Testing Failure and Replays
1. Open the [Dashboard](http://localhost:3000/dashboard).
2. Create a rule with a **Slack Simulation** action.
3. In the Slack message template input, include the word `FAIL` (e.g. `System Alert FAIL`). This tells our worker stub to throw an error during execution.
4. Trigger the webhook. The run fails and appears in the log table with a red **Failed** badge and the error message: `Simulated Slack dispatch failure for testing recovery`.
5. Remove the word `FAIL` from the rule's config (or delete/re-create the rule without the trigger word).
6. Click the **Replay** button next to the failed run in the log table. The job is enqueued again, executes successfully, and updates its badge to **Success**.

---

## Scaling Analysis: 1.5 Million Webhooks / Day

### The Workload
- **Daily Volume**: 1.5 million webhooks / day $\approx$ 17.3 webhooks/second.
- **Spike Factor (10x)**: $\approx$ 173 webhooks/second.
- **SLA Requirement**: Rapid acknowledgment (< 50ms) to Shopify/CRMs.

---

### Phase 1: Where Does Our Current Design Break First?

If we deploy our current architecture to a single-node instance under a 10x spike (173 events/sec), it will bottleneck in three key areas:

#### 1. Ingestion CPU Bottleneck (Crypto Blocks the Event Loop)
- **Problem**: NestJS runs on a single-threaded Node.js event loop. For every incoming request, we execute a synchronous CPU-bound HMAC verification (`crypto.createHmac`).
- **Symptoms**: Under 173 req/sec, the event loop will block on cryptography, causing HTTP request queueing, response latencies to exceed Shopify's timeout threshold (typically 5 seconds), and Shopify to drop/re-deliver webhooks (creating a retry storm).
- **Measurement**: Monitor the `event_loop_lag` metric using `prom-client` or Node.js APMs. An event loop lag above 50ms indicates starvation.

#### 2. Synchronous Database Writes during Ingestion Path
- **Problem**: Our controller performs a synchronous MongoDB insert (`event.save()`) to register the webhook *before* responding with `200 OK`. Write operations involve disk I/O. Under heavy write volumes, Mongoose connection pools will saturate, and disk IOPS limits on standard database instances will be exceeded.
- **Symptoms**: The server will run out of database connections, and HTTP requests will hang waiting for MongoDB to respond.
- **Measurement**: Monitor MongoDB query execution time, disk IOPS utilization, and Mongoose active connections.

#### 3. Queue Processor Lag (Sequence Execution Bottleneck)
- **Problem**: If we have a single worker processing rules sequentially, and rules contain outbound network calls (like webhook dispatches to CRMs), a single worker will fall behind instantly. For example, if a downstream webhook takes 1 second to respond, one worker can only process 1 job per second. At 173 events/sec, the queue will accumulate millions of backlog items.
- **Symptoms**: The dashboard shows jobs stuck in `'queued'` or `'processing'` status, and the BullMQ wait list grows continuously.
- **Measurement**: Monitor the `waiting` and `delayed` job counts using BullMQ dashboard (`bull-board`) or Redis CLI commands.

---

### Phase 2: What Would We Change, and In What Order?

To scale the architecture to handle enterprise loads, we would implement changes in the following sequence:

#### Step 1: Remove MongoDB Writes from the HTTP Ingestion Path (Immediate Win)
- **Implementation**: Instead of writing the event payload to MongoDB during the HTTP request, the controller will perform the fast Redis `SET NX` check, write the payload to a fast Redis Stream or BullMQ queue, and immediately return `200 OK`. 
- **Why**: Redis is an in-memory database that easily handles 100k+ writes/sec. Offloading the MongoDB insert to the background worker removes disk I/O from the critical path of the HTTP response, cutting ingestion latency to < 10ms.

#### Step 2: Horizontal Scaling of Ingestion Nodes behind a Load Balancer
- **Implementation**: Run multiple stateless instances of the NestJS ingestion server inside a container orchestration platform (like Kubernetes or AWS ECS) behind a load balancer (Nginx / ALB).
- **Why**: Cryptographic signature verification is highly CPU-bound. Distributing incoming requests across multiple containers scales signature verification horizontally, preventing any single Node.js event loop from starving.

#### Step 3: Horizontal Worker Scaling and BullMQ Concurrency Configuration
- **Implementation**: Configure BullMQ workers with a high `concurrency` option (e.g. 50-100 concurrent jobs per container) to handle network I/O wait times concurrently. Run multiple worker containers in ECS/Kubernetes.
- **Why**: Worker bottlenecks are primarily caused by waiting for external APIs (CRMs, Slack). Increasing worker concurrency allows the Node.js event loop to switch to other active rules while waiting for network responses.

#### Step 4: Multi-Tenant Queue Isolation (Fair-Share Queuing)
- **Implementation**: Avoid putting all tenants into a single queue. Instead, implement a **parent router** that routes jobs into separate tenant-specific queues (e.g. `queue:tenant_acme`, `queue:tenant_globex`). 
- **Why**: Under flash sales, Acme Corp will produce 1,000s of events per second. Without isolated queues, Acme's jobs will saturate the queue, starving smaller tenants (Globex) of their rule evaluations. Separating queues allows us to allocate more worker instances to high-volume queues while ensuring small tenants maintain instantaneous processing.

#### Step 5: MongoDB Sharding by `tenantId`
- **Implementation**: Shard the MongoDB database using `tenantId` as the shard key.
- **Why**: Sharding routes read and write operations for a specific tenant to a specific database node. Acme's massive write operations will target a dedicated database cluster, completely isolating Globex's read/write operations and avoiding cross-tenant database performance degradation.
