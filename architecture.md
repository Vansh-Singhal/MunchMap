# MunchMap architecture and coding practices

**The architecture and coding practices documented here MUST be followed STRICTLY by every contributor and agent working on this project.** Read this file before adding, moving, or modifying code. Keep each responsibility in its designated service and layer.

These rules formalize the existing project structure. Current implementation limitations are identified separately; they are not patterns to copy. If a task requires a different architectural boundary, a new layer, or an ambiguous domain decision, ask the user before making that change. Update this document when an authorized change affects its rules.

## 1. Service boundaries

MunchMap is a multi-service backend in a single repository. Each implemented application has its own package manifest, lockfile, TypeScript configuration, entry point, and Dockerfile.

| Directory | Responsibility | Code that belongs here |
| --- | --- | --- |
| `Gateway/` | Client-facing GraphQL API and REST delegation | GraphQL schemas, resolvers, service HTTP adapters, GraphQL context, and cookie forwarding |
| `UserService/` | Identity and user accounts | Registration, login/logout, passwords, profiles, account deletion, JWT generation, and admin user management |
| `VendorService/` | Food outlets | Outlet records, outlet details, opening hours, and open/closed status |
| `MenuService/` | Food catalog | Menu items, descriptions, prices, categories, image URLs, and availability |
| `OrderService/` | Orders and fulfillment | Order records, ordered-item snapshots, totals, order numbers, retrieval, and status transitions |
| `NotificationService/` | Telling people about events | In-app notifications, read state, email texts, sending, and retries |
| `PaymentService/` | Payments and refunds | Payment records, provider adapters, webhooks, refunds, and checks for missed payments |

**STRICTLY preserve domain ownership.** Do not put order business logic in the gateway or menu service, account operations in the vendor service, or payment processing in an unrelated controller.

Services must not import another service's controllers or Mongoose models, or directly operate on another domain's collections. Use an explicit service API when cross-domain communication is required. The gateway delegates to domain services over HTTP and must not acquire database models or business-rule implementations.

### Current topology

```mermaid
flowchart TD
    Client[External client - not included] --> Gateway[GraphQL Gateway]
    Gateway -->|Implemented REST delegation| User[UserService]
    Gateway -->|Implemented REST delegation| Vendor[VendorService]
    Gateway -->|Implemented REST delegation| Menu[MenuService]
    Menu -->|Ownership and visibility HTTP lookups| Vendor
    Gateway -->|Implemented REST delegation| Order[OrderService]
    Order -->|Outlet lookups| Vendor
    Order -->|Item and price lookups| Menu
    User --> Mongo[(Shared MongoDB instance)]
    Vendor --> Mongo
    Menu --> Mongo
    Order --> Mongo
    Gateway -->|Implemented REST delegation| Notification[NotificationService]
    Notification -->|Recipient lookups with a service key| User
    Notification -->|Owner lookups with a service key| Vendor
    Notification --> Mongo
    User & Vendor & Menu & Order & Payment & Notification -->|Publish events| Rabbit[(RabbitMQ)]
    Rabbit -->|Live events| Gateway
    Rabbit -->|Durable queues| Vendor & Order & Payment & Notification
    Gateway --> Redis[(Redis)]
    User -->|Attempt limits| Redis
    Vendor -->|Public page cache| Redis
    Menu -->|Public page cache| Redis
    Order -->|Order limits| Redis
    User & Vendor & Menu & Order & Payment & Notification -->|Ended logins| Redis
    Gateway -->|Implemented REST delegation| Payment[PaymentService]
    Payment -->|Order amount and status with the student's login| Order
    Payment --> Mongo
    Payment <-->|Checkout orders, refunds, signed webhooks| Provider[Payment provider]
```

User/auth/admin, vendor, menu, order, payment, and notification operations are exposed through GraphQL. The client arrows describe API access, not an existing frontend. The gateway uses REST adapters, not Apollo Federation.

## 2. Domain service layout: follow STRICTLY

```text
<Service>/
  package.json
  package-lock.json
  tsconfig.json
  dockerfile
  src/
    index.ts
    routes/
    controllers/
    models/
    types/
    config/
    utils/
    middleware/           UserService's existing spelling
    middlewares/          Every other service's spelling
```

The middleware folders above are service-specific alternatives, not two folders to create in every service. `VendorService`, `MenuService`, `OrderService`, `PaymentService`, and `NotificationService` use `middlewares/`; `UserService` uses `middleware/`. PaymentService also has `src/providers/`, which holds one adapter per payment provider behind the `PaymentProvider` type. Preserve the established spelling in each existing service rather than creating parallel folders or renaming them incidentally.

| Location | Responsibility | Placement rule |
| --- | --- | --- |
| `src/index.ts` | Startup, Express middleware registration, route mounting, database initialization, listening | Keep endpoint implementations and business rules out of the entry point |
| `src/routes/` | HTTP methods, paths, controller bindings, authentication and role middleware attachment | Routes dispatch requests; do not put database queries or order calculations here |
| `src/controllers/eventController.ts` | Reactions to events from other services | Consumers call these; validate the event with a Zod schema from `types/events.ts`, and make repeating it harmless |
| `src/controllers/` | Request validation, domain behavior, database operations through local models, HTTP status and response construction | Existing business logic lives here; do not introduce a separate service/repository layer without an agreed architecture change |
| `src/models/` | Mongoose schemas, model interfaces, persisted fields, defaults, constraints, timestamps | Keep persistence definitions here, not in routes, gateway resolvers, or request-type files |
| `src/types/` | Request-body and other reusable TypeScript contracts | Define input shapes here; do not create Mongoose models or execute requests here |
| `src/config/` | Infrastructure connection setup | Database connection initialization belongs here |
| `src/utils/` | Small reusable helpers and runtime configuration exports | Follow existing helpers such as `config.ts`, `handleError.ts`, and `generateToken.ts`; do not turn utilities into a second business-logic layer |
| Existing middleware folder | JWT verification, request identity, role checks | Attach protection in routes; perform resource-specific ownership checks alongside the relevant domain operation |

The normal request path is:

```text
Express entry point -> route -> applicable middleware -> controller
                    -> local Mongoose model -> MongoDB -> HTTP response
```

## 3. GraphQL division: follow STRICTLY

GraphQL belongs in `Gateway/src/graphql/`. Keep schema definitions, resolvers, and HTTP adapters separate. Do not collapse them into a single file.

```text
Gateway/src/
  index.ts
  graphql/
    createApolloGraphqlServer.ts
    createSubscriptionServer.ts
    schema/
      base.schema.ts
      auth.schema.ts
      user.schema.ts
      admin.schema.ts
      vendor.schema.ts
      menu.schema.ts
      order.schema.ts
      payment.schema.ts
      notification.schema.ts
      index.ts
    resolvers/
      auth.resolver.ts
      user.resolver.ts
      admin.resolver.ts
      vendor.resolver.ts
      menu.resolver.ts
      order.resolver.ts
      payment.resolver.ts
      notification.resolver.ts
      index.ts
    loaders/
      auth.api.ts
      user.api.ts
      admin.api.ts
      vendor.api.ts
      menu.api.ts
      order.api.ts
      payment.api.ts
      notification.api.ts
    utils/
      buildCookieHeader.ts
      handleError.ts
      livePubSub.ts
      liveConnections.ts
      visibleOutlet.ts
      queryLimits.ts
      outletLoader.ts
      nestedMenus.ts
  types/
    user.types.ts
    vendor.types.ts
    menu.types.ts
    order.types.ts
    payment.types.ts
    notification.types.ts
    event.types.ts
    apiError.types.ts
  utils/
    context.ts
    config.ts
    clientAddress.ts
    rateLimiter.ts
    logger.ts             structured logs and the request ID
    operations.ts         health, metrics, and clean stopping
  middlewares/
    requestLimit.ts
    requestLog.ts
  config/
    redis.ts              Redis connection for shared limits
    httpClient.ts         adds the request ID to service calls
    rabbitmq.ts           live event consumer
```

### Schema rules

- Put shared GraphQL types and root `Query`/`Mutation` definitions in `schema/base.schema.ts`. Reuse existing shared types such as `User` and `BasicResponse`.
- Put each domain's operation definitions, domain response types, and inputs in its own `schema/<domain>.schema.ts` file.
- Use `extend type Query` and `extend type Mutation` in domain modules, matching the existing pattern.
- Register every schema module in `schema/index.ts`, which exports the `typeDefs` collection.
- Do not embed schemas inside resolvers, adapters, or `Gateway/src/index.ts`.

### Resolver rules

- Put each domain's resolver map in `resolvers/<domain>.resolver.ts`.
- Resolvers receive arguments and `GQLContext`, delegate to the corresponding API adapter, and return its result. Keep them thin.
- Compose `Query` and `Mutation` maps in `resolvers/index.ts` using the existing object-spread pattern. Do not silently overwrite an existing operation name.
- Do not put Axios requests, Mongoose queries, password hashing, or domain state-transition rules in resolvers.

### HTTP adapter rules

- Put service HTTP calls in `loaders/<domain>.api.ts`. Despite the folder name, these are Axios adapters, not DataLoader batching implementations.
- Keep downstream URLs, request bodies, timeout settings, credential forwarding, and downstream-error translation in these modules.
- Use the existing `buildCookieHeader` helper for request-cookie forwarding and `setResponseCookies` for operations that change response cookies.
- Follow the existing five-second request timeout unless the task calls for a deliberate change.
- Use `graphql/utils/handleError.ts` for the existing downstream-error response convention.
- Read service base URLs from runtime configuration. User-service adapters append `/auth`, `/users`, and `/admin`, so `USER_SERVICE_URL` must include the service's `/api` prefix.
- Vendor adapters read `VENDOR_SERVICE_URL`, including `/api/vendor`. Forward the existing token cookie for every vendor call, including browsing so that verified admins retain visibility. Vendor authorization, validation, ownership, and state changes remain in VendorService. Keep vendor document IDs and account IDs distinct in gateway inputs.
- Vendor GraphQL response payloads are nullable so REST failures can return `success: false`, `message`, and optional field validation `errors` without GraphQL null-propagation errors. The public `Vendor` type excludes the account association and internal version key.

### Nested field rules

- Nested fields are additions: `Order.outlet`, `MenuItem.outlet`, `Vendor.menuItems`, and `UserResponse.outlet` sit beside the existing ID fields, which keep their meaning. Nested fields are nullable so that a failing service empties only its own part of a response.
- Batching lives in `graphql/utils/` (`outletLoader.ts`), not in `loaders/`, which holds HTTP adapters. Load outlets through `loadOutlet`, which calls `GET /api/vendor/batch` for up to 50 IDs and matches results by ID.
- Batch loaders belong to one request context and are never shared between users. WebSocket contexts set `live`, which disables result caching because those connections stay open for hours.
- One request loads menus for at most 10 outlets, because each needs its own MenuService call.
- Type resolvers sit in their domain's resolver file and are registered in `resolvers/index.ts`.
- Visibility stays in the services. A nested field must not return anything a direct request would refuse.

### Context and TypeScript contract rules

- Request-scoped Express objects, cookies, token, and headers belong in `Gateway/src/utils/context.ts` and its `GQLContext` interface.
- Reusable gateway input and response interfaces belong in `Gateway/src/types/`. Existing account contracts live in `user.types.ts`; new domains should have corresponding domain type files.
- Keep GraphQL SDL, TypeScript interfaces, adapter payloads, and REST responses aligned. A TypeScript cast does not resolve a runtime mismatch.
- Schema and Apollo construction belong in `graphql/createApolloGraphqlServer.ts`; the WebSocket subscription transport belongs in `graphql/createSubscriptionServer.ts`; Express startup and `/graphql` mounting belong in `Gateway/src/index.ts`.

### Example: adding an authorized menu GraphQL operation

1. Implement or reuse the menu REST operation in `MenuService`, with its route, controller, local model, and request contract in the appropriate folders.
2. Add the menu SDL to `Gateway/src/graphql/schema/menu.schema.ts`.
3. Add gateway menu contracts to `Gateway/src/types/menu.types.ts`.
4. Add the REST adapter to `Gateway/src/graphql/loaders/menu.api.ts`.
5. Add the thin resolver to `Gateway/src/graphql/resolvers/menu.resolver.ts`.
6. Register the schema and resolver in their respective `index.ts` composition files.
7. Check the full contract and credential flow through the gateway and service.

MenuService follows this division with `menu.schema.ts`, `menu.resolver.ts`, `menu.api.ts`, and `menu.types.ts`.

## 4. Coding practices: follow STRICTLY

### TypeScript and contracts

The implemented applications use TypeScript with ES2020 output and CommonJS modules. Preserve the existing strict compiler options: `strict`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes`.

Do not disable these settings to make a change compile. Type request parameters, bodies, responses, and authenticated identity in their correct Express generic positions. Reuse existing domain interfaces; use `unknown` and narrowing for untrusted values and caught errors rather than adding unchecked `any` or assertions. Existing uses of `any` are limitations, not the preferred pattern for new code.

Runtime validation belongs at the service request boundary; TypeScript types alone do not validate incoming JSON. Persisted constraints belong in Mongoose schemas. Keep updateable fields explicit and apply relevant schema validation when changing records.

### Naming and modularity

Follow the naming and export conventions of the service being edited. Existing domain files use names such as `vendorController.ts`, `menuRoutes.ts`, and `createMenuBody.ts`; order routes use `orderRouter.ts`. Gateway modules use `<domain>.schema.ts`, `<domain>.resolver.ts`, and `<domain>.api.ts`.

Reuse existing helpers and modules before adding duplicates. Keep reusable input contracts in `types/`, route registration in `routes/`, and behavior in `controllers/`. Avoid unrelated renames, mass formatting, dependency changes, or folder restructuring in a feature fix.

### Async operations and responses

Use the existing `async`/`await` style for network and database operations, with errors handled at the appropriate controller or adapter boundary. REST responses follow `{ success, message, ...payload }`; gateway response types must reflect that structure. Use meaningful HTTP statuses and preserve documented payload names.

Reuse each service's existing error helper where available. UserService uses `utils/handleError.ts` for consistent account errors, including duplicate-email conflicts and invalid persisted data. Never return secrets. Log through `utils/logger.ts`, following "Operations".

### Authentication and domain authorization

JWT generation belongs to `UserService`; verification and role middleware remain in the relevant domain service. Tokens are currently read from the `token` cookie and verified with `verifyToken`, which uses `JWT_KEY` and, while the key is being replaced, `JWT_PREVIOUS_KEY`. The gateway forwards cookies to downstream services and relays cookie changes to the client.

Keep route protection visible in the route module. Place resource-ownership and domain-specific checks with the relevant controller operation. Reuse account password hashing and password-exclusion patterns. Do not copy an existing missing authorization check or full-user authentication response into new code.

### Configuration and infrastructure

Keep runtime values in environment configuration and existing configuration modules. Do not commit secrets or generated `dist/` and `node_modules/` directories. Preserve exact directory casing in references and build contexts.

Each service owns its dependency manifest, lockfile, compiler configuration, and Dockerfile. Container orchestration belongs in root `docker-compose.yaml`, with deployment differences in `docker-compose.production.yaml`. Scripts and settings for the infrastructure belong in `operations/`, and automated checks in `.github/workflows/`. Do not assume a root npm workspace exists. Redis holds shared limit counters ("Request protection"), copies of public pages ("Caching"), and the times at which logins were ended ("Ended logins"); other uses need agreement. RabbitMQ carries the events listed in section 5.

Gateway, UserService, VendorService, MenuService, OrderService, PaymentService, and NotificationService expose `typecheck` (`tsc --noEmit`), runnable with `npm --prefix <Service> run typecheck` or `pnpm --dir <Service> typecheck`. Dependency installation remains `npm ci` using the existing npm lockfiles. Their local `pnpm-workspace.yaml` files disable automatic dependency replacement before script execution; they do not create a shared root workspace. Add explicit portable exported types when necessary, rather than weakening compiler settings.

All seven applications use two-stage Node 22 images, production-only runtime dependencies, a non-root runtime user, and `UV_THREADPOOL_SIZE=16`, without which an unreachable RabbitMQ slows calls between services. Compose publishes the gateway at `localhost:3000` and, on `127.0.0.1` only, VendorService at 3001, UserService at 3002, MenuService at 3003, OrderService at 3004, NotificationService at 3005, and PaymentService at 3006. Local use needs no settings: every secret has a public local value containing `munchmap-local`, and `NODE_ENV=development` keeps schema tools working. Never commit a real secret.

### Request protection: follow STRICTLY

- Only the gateway serves browsers. It accepts the origins in `ALLOWED_ORIGINS`, for HTTP and WebSocket alike, and CORS runs before every other middleware so that errors stay readable. Domain services send no CORS headers, and Compose publishes their ports on `127.0.0.1` only.
- The gateway limits requests per network address (`REQUEST_LIMIT_PER_MINUTE`). This is a flood guard: many students share one campus address, so stricter limits count accounts, not addresses.
- UserService limits login attempts per email and address (5 per 15 minutes) and per email (30 per hour), registrations per address (100 per hour), and wrong current passwords per account (5 per 15 minutes). Attempts are counted before the password check and cleared on success. OrderService limits placement per student (10 per minute). All are settings in the root `.env`, return 429 with `Retry-After`, and live beside the operation they protect.
- Limits use `utils/rateLimiter.ts` with Redis, falling back to each process's memory when Redis is unset or unavailable. An unavailable limiter never blocks a request. Compose Redis stores nothing on disk.
- `TRUST_PROXY` is the exact number of proxies in front of an application. UserService uses 1 behind the gateway, which passes the visitor address in `X-Forwarded-For`.
- `graphql/utils/queryLimits.ts` limits depth, root operations, expanded fields, and tokens for HTTP and WebSocket operations. Introspection fields are exempt and disabled in production. One connection holds at most 20 subscriptions.

### Ended logins: follow STRICTLY

- Deleting an account or changing a password ends every login issued before that moment. UserService stores the time as `loginsValidFrom`, checks it on every request, and is always right. It also writes `login:revoked:<userId>` to Redis for one day, the lifetime of a token.
- Every other service calls `isLoginRevoked` in its authentication middleware and answers 401. Public pages treat an ended login as an anonymous visitor instead. When Redis is unavailable the check passes, so an ended login can keep working in those services until its token expires. New services must include this check.
- Tokens carry `at`, their issue time in milliseconds, taken before the password is checked. The password change response sets a new cookie, which keeps the current device logged in.
- The gateway closes the account's WebSocket connections with code 4499.

### Internal endpoints: follow STRICTLY

- Personal data never travels in events. NotificationService looks up a name and email (`GET /api/internal/users/:id` in UserService) or an outlet's owner (`GET /api/vendor/internal/:vendorId/owner` in VendorService) when it needs them.
- These routes require the `X-Service-Key` header to match `NOTIFICATION_SERVICE_KEY` and are closed when it is unset. The gateway never calls or forwards them. Give any future caller its own key.

### Caching: follow STRICTLY

- Only VendorService and MenuService cache, and only finished public responses: single outlets, public outlet lists, public menus, and single listed items. Never cache orders, accounts, payments, owner or admin views, or anything read with a user's identity.
- Use `utils/publicCache.ts`. `readPublic(scope, page, live, load)` serves or stores a page; `clearPublic(...scopes)` makes every page of a scope unreachable by replacing its random version marker. Save to MongoDB first, then clear. Never delete pages by searching keys.
- Pages expire after about `CACHE_SECONDS` (60, varied by 20%), which bounds staleness if clearing fails. Raise the `v1` in the key prefix when a cached response changes shape.
- Requests with `Cache-Control: no-cache` read MongoDB directly. OrderService sends it on every lookup so that prices, availability, and open status are live when an order is placed, and MenuService passes it on to VendorService. The gateway does not forward this header from clients.
- MenuService checks the outlet through VendorService on every public request, so a deactivated outlet hides cached menus.
- Services work without Redis. After a Redis error, reads skip the cache for five seconds. Hits, misses, and skipped reads are logged every five minutes.

### Operations: follow STRICTLY

**Health.** Each service answers `/health/live`, `/health/ready`, and `/metrics` on `OPERATIONS_PORT` (9464 in Compose, off when unset). This port is separate from the API and must never be published. Ready means that startup is finished, MongoDB answers, and the service is not stopping. RabbitMQ and Redis do not count, because services keep working without them. Compose starts services in order of readiness but never restarts one for being unready: during a database outage that would only make things worse.

**Stopping.** On SIGTERM a service reports not ready, finishes open requests and the event in hand, closes its connections, and exits; after 20 seconds it gives up. The gateway closes live connections first, and clients reconnect. Register new connections and consumers in the `serveUntilStopped` call in `index.ts`. Compose restarts a process that crashed.

**Logs.** Write JSON lines with `logger` from `utils/logger.ts`, never `console`. Log IDs, statuses, and `errorName(error)`. Never log messages of unknown errors, bodies, cookies, tokens, passwords, payment payloads, names, or email addresses. `SettingError` marks configuration errors whose message is safe to print.

**One request ID.** The gateway gives every request an ID and returns it as `X-Request-Id`. Each service reads it in `logRequests`, adds it to its log lines, forwards it to other services, and stores it with the events it causes, so consumers log the same ID. New HTTP calls and events must do the same. Events are logged with their record IDs, so searching the logs for an order ID finds its whole history, and each line leads to the request behind it.

**Alerts.** `docker compose --profile monitoring up -d` adds Prometheus (`localhost:9090`) and Alertmanager with the rules in `operations/alerts.yml`: a service that is down or not ready, failing or slow requests, events set aside or piling up, and payments that need a person. Local alert emails arrive in Mailpit. Label metrics by route, never by ID.

**Secrets.** `checkSecrets` makes every service refuse to start with `NODE_ENV=production` while any setting contains `munchmap-local` or a login key is shorter than 32 characters. Keep that marker in every new local secret. To replace the login key, move the old one to `JWT_PREVIOUS_KEY`, set a new `JWT_KEY`, restart, and clear `JWT_PREVIOUS_KEY` after a day. The NODE_ENV default inside the images is `production`.

**Database logins.** `operations/mongo-users.js` runs before the services and gives each one a login for its own database only. It can run again, so changing a password takes a new value and `docker compose up -d`. The MongoDB root password is fixed when the volume is created. MongoDB is pinned to an exact version; upgrade it deliberately, after a backup.

**Unique indexes.** Services build their indexes before they accept requests, and stop when one cannot be built. Before adding a unique index, check existing data for duplicates.

**Backups.** `docker compose run --rm backup` writes one compressed backup to the `mongo_backups` volume. Production writes one a day and keeps them for 14 days. `docker compose run --rm restore <file>` restores into an empty volume and refuses to touch existing data; stop the services first. Copy backups to another machine, since the volume dies with its disk, and protect them, since they contain personal data. A backup taken while services run is not an exact moment across databases. Payments made after the backup are missing from it: compare with the provider's records after a restore.

**Production.** Copy `.env.example` to `.env`, set every secret, then run `docker compose -f docker-compose.yaml -f docker-compose.production.yaml up -d --build`. A reverse proxy on the same machine must add HTTPS and forward `/graphql`, with WebSocket support, to port 3000, and only `/api/payments/webhooks/razorpay` to port 3006. Nothing else is reachable.

### Verification and documentation

For code changes, run the affected implemented service's `npm run build` and relevant checks for the behavior changed. Gateway contract changes need validation on both sides of the HTTP boundary. Report pre-existing failures and unavailable checks accurately; do not weaken compiler rules or claim unperformed verification.

`UserService`, `VendorService`, `MenuService`, `OrderService`, `PaymentService`, and `NotificationService` have Node's built-in test runner and focused MongoDB integration tests under `tests/`; `npm test` builds the service and runs them against a temporary MongoDB process using `mongodb-memory-server-core`. Each service pins that MongoDB version in the `config.mongodbMemoryServer` field of its `package.json`; the first run downloads the binary to a shared user cache. Gateway's `npm test` builds it and tests account, vendor, menu, and order GraphQL-to-HTTP contracts against a local HTTP test server, including cookie forwarding, pagination, errors, and public field visibility. `.github/workflows/tests.yml` runs every suite, a dependency audit, and a start of the whole Compose project for each pull request; its `All tests` check is the one to require in the branch rules for `main`. ESLint and Prettier are not configured. Keep project-purpose content in `Readme.md`, and architecture, code placement, and contributor rules in this file. Root `AGENTS.md` directs agents to this document.

### UserService-specific rules

- Preserve `src/middleware/` and the existing auth/user/admin route modules. Runtime Zod schemas live in `src/types/userBody.ts`; existing registration/login request contracts infer their types from these schemas. Validation rejects unknown fields, invalid types, malformed IDs, and empty updates. Query parsing uses `res.locals.validatedQuery`, as in VendorService.
- Public registration accepts `student` and `vendor` only. Admin accounts are made by changing the `role` of a registered account to `admin` in `userdb.users`; there is no public admin registration or seed command. Login remains role-specific and issues the existing one-day HS256 JWT in the `token` cookie only. The token is never included in a response body.
- UserService verifies JWT payloads, then checks the account still exists and takes its current role from its own database. Deleted accounts are rejected with 401; admin routes require the current admin role. Other services trust verified JWT claims unless the login was ended early ("Ended logins"). Logout only clears the cookie.
- Contact is a required string, preserving leading zeros and formatting without country-specific restrictions. Emails are trimmed and lowercased at registration, login, and admin editing, with a unique persisted email index. No existing-record migration is included because there are no existing user records to preserve.
- Profile updates allow name/contact only. Admin updates allow name/contact/email only, through both REST and GraphQL. Neither operation accepts role or password changes. Password changes require the current password and a nonempty new password string; passwords are not trimmed or subject to extra strength rules in this development pass.
- Passwords are bcrypt-hashed in auth/password controllers. Model queries exclude passwords by default; login and password changes explicitly select them. Model JSON serialization removes password and the internal version key, including from newly created and login documents. Avoid lean/raw responses that bypass that serialization.
- Admin listings accept integer `offset` (default 0, nonnegative) and `limit` (default 10, positive), capped at 50. Sort by `_id` ascending; return `users`, `total`, `offset`, `limit`, and `count`. Results and totals are separate reads and may differ during concurrent writes. The gateway exposes the same pagination and nullable response payloads/metadata for failures.
- Duplicate emails, including concurrent creation or admin-edit conflicts, return 409. Validation returns 400 with field errors; missing target accounts return 404. Authentication fails with 401 and role denial with 403. Account deletion clears the personal fields and hides the account at once, then removes the record after `user.deleted` has been sent; other services react to the event.
- `MONGO_URI` takes precedence; otherwise explicit `MONGO_USERNAME` and `MONGO_PASSWORD` are required. `MONGO_DB_NAME` defaults to and explicitly selects `userdb`. Startup validates the port and requires `JWT_KEY`, awaits MongoDB, then listens. Exported `createApp` allows integration tests without starting a second listener or database connection.
- Account gateway adapters reuse `userServiceUrl` and `userRequestOptions` from `loaders/user.api.ts`, along with existing cookie/error helpers. Account validation errors are exposed through the shared GraphQL `ValidationError` type. Secure/SameSite=None token cookies are retained; cookie clearing uses the same options.
- No persistent demo-data script, seed command, or fixture file is included. Demo accounts can be inserted directly using local, ignored `.env` settings; never commit credentials or add startup seeding.

### VendorService-specific rules

- Create an outlet only after vendor login. `requireVendor` in `src/middlewares/authMiddleware.ts` verifies the existing `token` cookie, permits the `vendor` role only, and sets `vendorUserId` to the account ID. Administrators decide on approval and cannot write anything else in outlet records.
- The outlet's `user` association is immutable and derived from authenticated identity. It is distinct from the outlet document `_id`. Every update filters by both `_id` and `user` atomically; unknown or unowned outlets return 404.
- New outlets start with `approval: "pending"`, DEACTIVATED (`isActive: false`), and CLOSED (`isOpen: false`). Activation atomically requires `approval: "approved"`, which only an admin can set. Rejecting an outlet, also a live one, deactivates and closes it; orders it already has stay open. Both decisions tell the owner through `outlet.approved` and `outlet.rejected`. Opening hours are display-only. One outlet per account is enforced by the unique `user` index, including concurrent creation; conflicts return 409.
- Runtime request schemas and inferred input types live in `src/types/createVendorBody.ts`. `src/middlewares/validateRequest.ts` applies these Zod schemas at the route boundary. Unknown fields and invalid types are rejected. Controllers keep domain logic; runtime validation does not replace ownership checks.
- Optional campus, outlet description, image URL, and phone are editable outlet details. Campus and location are free text. Phone is a string; image URLs are HTTP(S) references, not an upload integration. No new arbitrary length limits or phone-country rules have been imposed.
- Public responses omit `user` and the internal version key. They retain the outlet document ID and outlet details. Activated outlets remain listed when CLOSED. Deactivated outlets are excluded from non-admin listings and return 404 on non-admin lookup by outlet ID or user ID. Admin visibility requires a verified admin JWT, but apart from approval admins cannot write outlets. Owners can retrieve their own deactivated outlet through `/me` and manage it.
- Activation/deactivation use dedicated actions, separate from OPEN/CLOSE and general details editing. Deactivation atomically sets `isActive: false` and `isOpen: false`; opening atomically requires `isActive: true`, preventing simultaneous OPEN and deactivation from leaving an inactive outlet open. Activation alone does not open a newly created or deactivated outlet. General edits cannot change `user`, `isActive`, or `isOpen`.
- Listings accept `offset` (default 0) and `limit` (default 10). Both are integers; offset is nonnegative and limit is positive. `limit` is capped at 50. Responses include `vendors`, `total` matching the viewer's visibility filter, `offset`, `limit`, and `count` returned. Sort by `_id` ascending to keep offset paging deterministic. Page results and totals are separate reads and may differ if records change during a request.
- Updates currently use the latest write to a field, without stale-edit rejection, as requested. Records without an explicit persisted `isActive: true` are hidden from non-admin browsing. At startup, outlets from before approval existed become `approved` when they are active and `pending` otherwise.
- `MONGO_URI` takes precedence for connection details; otherwise explicit `MONGO_USERNAME` and `MONGO_PASSWORD` are required. `MONGO_DB_NAME` defaults to `vendordb` and explicitly selects that database even when the URI omits a database or names another one. Startup awaits database connection and requires `JWT_KEY`.
- Browsers reach VendorService only through the gateway. The service sends no CORS headers.

#### Vendor REST endpoints

All paths are relative to `/api/vendor`:

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /` | Vendor | Create an outlet after login; owner derived from JWT |
| `GET /me` | Vendor | Retrieve own outlet, including when deactivated |
| `GET /batch?ids=a,b` | Public; admin JWT reveals deactivated outlets | Up to 50 outlets by ID; hidden and missing ones are omitted |
| `GET /?offset=0&limit=10` | Public; admin JWT reveals deactivated outlets | List outlets with pagination and viewer-specific totals; admins can add `approval=pending` |
| `GET /:vendorId` | Public; admin JWT reveals deactivated outlets | Lookup by outlet document ID |
| `GET /user/:userId` | Public; admin JWT reveals deactivated outlets | Existing lookup by account ID; response still omits account association |
| `PUT /:vendorId` | Owning vendor | Partially update outlet details |
| `PATCH /:vendorId/status` | Owning vendor | Set OPEN/CLOSE using `{ "isOpen": true/false }`; activation required for OPEN |
| `PATCH /:vendorId/activate` | Owning vendor | Activate an approved outlet; no request body needed |
| `PATCH /:vendorId/deactivate` | Owning vendor | Deactivate and close an outlet; no request body needed |
| `PATCH /:vendorId/approval` | Admin | Decide with `{ "approval": "approved" }` or `"rejected"` |

Creation requires `outletName` and `location`; `campus`, `openingHours`, `description`, `imageUrl`, and `phone` are optional. Zod request validation stays in the existing types/middleware layers. Parsed query data is passed through `res.locals.validatedQuery` because Express 5 exposes query parameters through a getter.

### MenuService-specific rules

- Menu items belong to the outlet document ID in `vendor`, not the vendor account ID. Resolve the logged-in vendor's outlet via VendorService `GET /api/vendor/me`, forwarding only the token cookie. Never import VendorService models or access its collections. Cross-service transport belongs in the small `utils/vendorApi.ts` helper; decisions remain in menu controllers.
- Only vendors can create or modify items; admins cannot write. Every item update filters atomically by item ID and the resolved owned outlet ID. Owners can manage their full menu while the outlet is closed or deactivated. The outlet association is immutable.
- New items are unlisted (`isListed: false`) and available (`isAvailable: true`). Creation accepts details only. Dedicated listing and availability actions change one flag at a time. Unlisting/relisting preserves availability. No archive state or permanent-delete endpoint exists in this milestone.
- Anonymous browsing returns only explicitly listed items belonging to an active outlet. Unavailable items remain visible. Closed active outlets keep their menus visible. Public single-item lookup also hides unlisted items and items at deactivated/missing outlets with 404. Public outlet lookups deliberately omit identity cookies, including admin cookies; elevated browsing is not implemented for menus. Owners use dedicated management endpoints.
- Runtime Zod schemas and inferred inputs live in `types/createMenuBody.ts`. Reject unknown fields, malformed IDs, empty edits, invalid types, non-HTTP(S) image references, negative prices, and prices with more than two decimal places. Optional descriptions/categories remain simple strings; image URLs are references, not uploads.
- Currency is INR only. REST and GraphQL accept/return `price` in rupees and return `currency: "INR"`. Persist only integer `pricePaise`, including zero, bounded by JavaScript's safe integer range. Decimal digits are converted without floating-point multiplication or silent rounding. Responses omit `pricePaise` and `__v` using model serialization; do not bypass this with lean/raw responses.
- Public and owner listings use integer offset/limit with defaults 0/10, ascending `_id` sort, a maximum limit of 50, and `menuItems`, `total`, `offset`, `limit`, and `count`. Public totals count only listed items; owner totals include unlisted items. Page and total reads are separate.
- VendorService requests time out after five seconds. Upstream authorization/not-found responses retain 401/403/404; network errors, timeouts, malformed payloads, and upstream server failures return 503 without exposing credentials or internal upstream errors. Ownership and public visibility are checked per request, without a distributed transaction; simultaneous changes across services can race.
- `MONGO_URI` takes precedence, explicit database selection defaults to `menudb`, and startup requires `JWT_KEY` and `VENDOR_SERVICE_URL` (including `/api/vendor`) before awaiting MongoDB and listening. Export `createApp` for tests. Browsers reach the service only through the gateway, so it sends no CORS headers.
- Gateway menu adapters use `MENU_SERVICE_URL` including `/api/menu`, five-second timeouts, existing cookie/error helpers, shared GraphQL `ValidationError`, and nullable payload/metadata fields on failures. Gateway owns no menu pricing or visibility rules.
- This replaces the prototype account-ID association and rupee persistence shape. No automatic migration or destructive cleanup of legacy menu records is performed. Existing prototype data needs an explicitly agreed migration before reuse.

#### Menu REST endpoints

All paths are relative to `/api/menu`:

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /createItem` | Vendor with an outlet | Create unlisted, available item; name and rupee price required |
| `GET /me?offset=0&limit=10` | Vendor | List own items, including unlisted |
| `GET /me/:menuId` | Owning vendor | Retrieve own item, including unlisted |
| `GET /vendor/:vendorId?offset=0&limit=10` | Public | Listed items at an active outlet, including unavailable items |
| `GET /:menuId` | Public | Listed item at an active outlet |
| `PATCH /:menuId` | Owning vendor | Edit name, description, category, image URL, or rupee price |
| `PATCH /:menuId/listing` | Owning vendor | Set `isListed`; availability unchanged |
| `PATCH /:menuId/availability` | Owning vendor | Set `isAvailable`; listing unchanged |

### OrderService-specific rules

- Every placement carries an `idempotencyKey` UUID, unique per student through a partial index that ignores older orders without one. Repeating a key with the same basket returns the original order with 200, before any outlet or menu lookup; a different basket returns 409. Clients create one key per checkout and reuse it only when retrying.
- Only students place orders. The request contains `vendorId` (outlet document ID) and 1 to 50 distinct items with `menuItemId` and `quantity`; Zod schemas live in `types/orderBody.ts`. Prices, names, totals, and status are never accepted from the client.
- Placement checks VendorService for an active, open outlet and MenuService for each listed item, its outlet, price, and availability. These lookups are anonymous, time out after five seconds, and fail closed with 503. Transport lives in `utils/serviceApi.ts`, `utils/vendorApi.ts`, and `utils/menuApi.ts`; decisions stay in the controller. Outlets and prices can change between the lookup and the save because no distributed transaction is used.
- Orders embed item snapshots and the outlet name, which stay readable after an outlet is renamed or deactivated. Orders placed before the outlet name was saved return it empty. Money persists as integer `pricePaise` and `totalPaise`; responses return rupee `price` and `totalPrice` with `currency: "INR"` through model serialization.
- `orderNumber` is unique across all outlets. `dailyNumber` restarts at 1 for each outlet at midnight India time, and `orderDate` stores that India calendar date. Both use atomic counters in the `counters` collection; a failed save can leave a gap.
- Students see their own orders, vendors see orders for the outlet resolved through VendorService `GET /me`, and admins can read all orders but not change them. Orders outside the viewer's access return 404.
- Status changes filter atomically by order, owner, and allowed current status; a conflicting change returns 409. Vendors accept, complete, or cancel. Students cancel only before acceptance. Only a `payment.succeeded` event with the exact order total sets `confirmed`; no endpoint does.
- An order must be paid for before its outlet can see it. `paymentDueAt` tells the student how long payment can be started (`ORDER_PAYMENT_MINUTES`, 15); five minutes later an unpaid order is cancelled by the system. A payment that arrives for a cancelled order is answered with `order.payment_rejected`, which returns the money. Orders that cost nothing are confirmed at once, and totals below ₹1 are refused because the provider cannot charge them.
- Upgrading a database with older `pending` orders cancels them, because they were never paid for.
- Startup requires `JWT_KEY`, `VENDOR_SERVICE_URL`, `MENU_SERVICE_URL`, and `RABBITMQ_URL`, then awaits MongoDB before listening. `MONGO_DB_NAME` defaults to `orderdb`. Prototype order records are not migrated.
- The gateway allows 15 seconds for order placement because it depends on nested service lookups; other order calls keep the five-second timeout.

#### Order REST endpoints

All paths are relative to `/api/orders`:

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /` | Student | Place an order |
| `GET /?offset=0&limit=10` | Admin | List all orders, newest first |
| `GET /me?offset=0&limit=10` | Student | List own orders, newest first |
| `GET /outlet?offset=0&limit=10` | Vendor | List orders for own outlet, newest first |
| `GET /:orderId` | Owning student, owning outlet, or admin | Retrieve one order |
| `PATCH /:orderId/status` | Owning vendor | Set `accepted`, `completed`, or `cancelled` |
| `PATCH /:orderId/cancel` | Owning student | Cancel a pending or confirmed order |

### PaymentService-specific rules: follow STRICTLY

- `PAYMENT_PROVIDER` must be set to `razorpay` or `sandbox`; there is no default. The sandbox moves no money: `payInSandbox` makes a pretend payment that goes through the same signed-webhook code. It does not exist while a real provider is active. Razorpay keys other than test keys are refused unless `ALLOW_LIVE_PAYMENTS=true`.
- There is one payment per order, enforced by a unique index. The amount comes from OrderService, read with the student's login, and never from the client. Store and compare integer paise only.
- Only a capture reported by the provider counts as payment: a webhook signed over the exact body bytes, or the provider's answer to a direct question. Never trust the browser saying it paid. Card data never reaches this system.
- `recordCapture` is the single entry for captures and is safe to repeat. An exact amount publishes `payment.succeeded`; a wrong amount is set to `review` and logged; a capture for a closed order, or a second one for the same order, is refunded.
- `order.cancelled` and `order.payment_rejected` return the full captured amount. Refunds are saved first and sent by a retrying worker with one idempotency key per payment. A refusal is retried like any other failure, because a low balance or another operation in progress passes. After 24 failed attempts (about 17 hours) the status becomes `refund_failed` and a person must act. Admins find these with `getAllPayments(input: { status: refund_failed })`, which also lists orders whose second payment could not be returned, and wrong amounts with `status: review`.
- Webhooks can get lost, so unpaid payments are checked with the provider after one minute and then less and less often for a day.
- Money goes to the platform's account. Paying outlets out, partial refunds, and cash are not implemented.
- In deployment, expose only `POST /api/payments/webhooks/razorpay` of this service to the internet, through the reverse proxy and without changing the body. Subscribe it to `payment.captured`, `order.paid`, and `refund.failed`.
- Payment records are kept when an account is deleted. They contain IDs and amounts but no names, emails, or card details.

#### Payment REST endpoints

All paths are relative to `/api/payments`:

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /` | Student | Start paying for an own pending order; repeating returns the same checkout |
| `POST /sandbox` | Student, sandbox only | Pretend to pay |
| `GET /order/:orderId` | Paying student or admin | Payment and refund state |
| `GET /?offset=0&limit=10&status=review` | Admin | List payments |
| `POST /webhooks/razorpay` | Provider signature | Receive provider events |

### NotificationService-specific rules

- One notification exists per source event and person, enforced by a unique index, so a repeated event has no effect. Notifications are kept for 90 days.
- Vendors are told about paid orders and about cancellations of those by the student or system, never about unpaid orders. Students are told about confirmation, acceptance, completion, refunds, and cancellations they did not make. Texts live in `utils/orderMessages.ts`.
- Email is sent for confirmed, accepted, and cancelled paid orders, refunds, outlet approval decisions, and password changes. Sending is separate from handling the event: the email state is saved with the notification, claimed for two minutes, and retried with growing delays. Mail older than one hour is not sent. A refused address is not retried. A crash between sending and saving can repeat an email; the message ID stays the same.
- Emails contain text and HTML; escape every value used in HTML. Email is off when `SMTP_URL` is empty. Compose sends to Mailpit, a local mail catcher readable at `http://localhost:8025`, and nothing leaves the machine.
- Startup requires `JWT_KEY`, `USER_SERVICE_URL`, `VENDOR_SERVICE_URL`, `NOTIFICATION_SERVICE_KEY`, and `RABBITMQ_URL`. `MONGO_DB_NAME` defaults to `notificationdb`.

#### Notification REST endpoints

All paths are relative to `/api/notifications` and return only the logged-in account's notifications:

| Method and path | Purpose |
| --- | --- |
| `GET /?offset=0&limit=10&unreadOnly=false` | List, newest first, with `unreadCount` |
| `GET /:notificationId` | Retrieve one |
| `PATCH /:notificationId/read` | Mark one as read |
| `PATCH /read` | Mark all as read |

## 5. Persistence and domain behavior

Compose runs a shared MongoDB instance with persistent `mongo_data` storage. Default logical databases are `userdb` for user, `vendordb` for vendor, `menudb` for menu, `orderdb` for orders, `paymentdb` for payments, and `notificationdb` for notifications. These settings do not authorize cross-domain database access.

Models relate records through ObjectIds: vendors associate with users, menus have a vendor field, and orders record user/vendor IDs and embedded item snapshots. MenuService resolves outlet ownership and public visibility through VendorService HTTP endpoints. OrderService checks outlets and menu items over HTTP when an order is placed; no cross-service Mongoose population is used.

The current order transitions are:

```mermaid
stateDiagram-v2
    [*] --> pending: Create
    pending --> confirmed: Payment
    pending --> cancelled: Student, or system when unpaid
    confirmed --> accepted: Vendor
    confirmed --> cancelled: Student or vendor
    accepted --> completed: Vendor
    accepted --> cancelled: Vendor
```

### Events

Work that the user waits for happens over HTTP. RabbitMQ only announces changes that have already been saved, on one durable topic exchange per domain:

| Exchange | Events | Published by | Received by |
| --- | --- | --- | --- |
| `munchmap.orders` | `order.created`, `order.confirmed`, `order.accepted`, `order.completed`, `order.cancelled`, `order.payment_rejected` | OrderService | Gateway, NotificationService, PaymentService (last two) |
| `munchmap.outlets` | `outlet.updated`, `outlet.removed`, `outlet.approved`, `outlet.rejected` | VendorService | Gateway, OrderService (`outlet.removed`), NotificationService (last two) |
| `munchmap.menus` | `menu.updated` | MenuService | Gateway |
| `munchmap.users` | `user.deleted`, `user.password_changed` | UserService | Gateway, VendorService, OrderService, NotificationService |
| `munchmap.payments` | `payment.succeeded`, `payment.refunded` | PaymentService | OrderService, NotificationService |
| `munchmap.notifications` | `notification.created` | NotificationService | Gateway |

**Publishing**

- Every message contains `eventId`, `type`, `occurredAt`, and record IDs. Order events add the status, numbers, outlet name, `confirmed` (whether it was ever paid for), and `cancelledBy` (`student`, `vendor`, or `system`). Never put names, emails, or other personal data in an event.
- Each event is stored in the record's `pendingEvents` in the same write as the change, and removed after the broker confirms it. Unsent events are retried every five seconds, so a RabbitMQ outage delays events without failing requests.
- Change events by adding fields. Old and new versions of a service run side by side during a release, so never rename or remove a field, and give new fields a default in the consumer's schema.
- The request ID travels as the message's `correlationId`.
- Delivery is at least once. Consumers must tolerate repeated or out-of-order events, using `eventId` where repetition matters.

**Services that must not miss events** use `config/eventQueue.ts`, which reads one durable quorum queue per service (`<service>.events`) and confirms a message only after it was handled. A failed message waits ten seconds in `<service>.events.retry` and is tried again for about an hour. Malformed messages, and those that never succeed, move to `<service>.events.failed`; nothing reads that queue, and the `EventsSetAside` alert reports it. After fixing the cause, move the messages back with the RabbitMQ shovel or management tools; handling them again is safe.

- `user.deleted` closes the outlet of that account, whatever its role by then, permanently and publishes `outlet.removed`. OrderService then cancels its pending, confirmed, and accepted orders.
- `user.deleted` for a student cancels the orders the student could still have cancelled (pending and confirmed). Accepted orders stay with the vendor. NotificationService deletes the account's notifications.

**Live updates**

- `outletOrderUpdated` starts with payment. The gateway passes an order event to the outlet only when `confirmed` is true.
- Each gateway instance reads events through its own temporary queue and serves `orderUpdated`, `outletOrderUpdated`, `outletUpdated`, `menuUpdated`, and `notificationReceived` at `/graphql` over WebSocket (`graphql-transport-ws`). Access is checked when subscribing, and every update reloads the record from its service with the subscriber's cookie. A hidden outlet or item arrives as `success: false` without details.
- Live updates are not replayed: events that arrive while a client or gateway is disconnected are missed, so clients must reload after reconnecting.
- WebSocket connections serve subscriptions only. Browser origins must match the gateway host or be listed in `ALLOWED_ORIGINS`. The gateway runs without live updates when `RABBITMQ_URL` is unset.

Transition enforcement belongs in `OrderService/src/controllers/orderController.ts`; allowed persisted statuses belong in `OrderService/src/models/Order.ts`. Do not introduce new transition semantics in gateway resolvers. Changes to payment confirmation, cancellation rules, numbering scope, or timezone require clarification when the task does not define them.

## 6. Existing limitations: do not mistake these for architectural rules

- The Razorpay adapter is tested against a local imitation of its API, not against Razorpay itself.
- Browsers may block the login cookie when the website and the gateway are on unrelated domains. Host them under one parent domain.
- `npm start` uses `ts-node`; the Dockerfiles build and run `dist/index.js`.
- Everything runs on one machine. MongoDB, RabbitMQ, and Redis are single instances, so losing that machine stops MunchMap until a backup is restored.
- Scheduled work (unpaid orders, refunds, emails, unsent events) and live updates allow several copies of a service, but this has not been tried under load.

Correct these only within the authorized task. When requirements or intended semantics are unclear, ask the user instead of inventing behavior or changing service boundaries.
