# In Expectation

A visual Monte Carlo workspace for exploring calculations under uncertainty.
Connect constants, probability distributions, operations and time loops to
build a model, then simulate possible outcomes and explore their distributions.
Save, share, import and export workflows, with light and dark themes available.

![Light-themed workflow editor showing a compound growth model](docs/screenshots/editor-light.png)

| A time loop's step graph in dark mode | Simulated outcomes and their distribution over time |
| --- | --- |
| ![Dark-themed editor showing the calculations inside a time loop](docs/screenshots/step-graph-dark.png) | ![Simulation results with a histogram and distributions over ten steps](docs/screenshots/simulation-results.png) |

## Architecture

React, TypeScript, Vite, React Flow and shadcn/ui provide the editor; a single
Python service runs simulations and stores users and workflows in SQLite.

The backend separates HTTP/authentication (`backend/main.py`), persistence
models and repositories (`backend/database.py`, `backend/repositories.py`),
and the calculation engine (`backend/simulation.py`). In the frontend,
`Workspace.tsx` coordinates the current workflow; `useGraphEditor.ts` owns
the editable graph and the workflow revision, `useSimulation.ts` manages simulation
requests and results, and `useWorkflowLibrary.ts` manages the workflow list
and file import/export. Graph compilation, API access, node rendering and
result visualization remain separate. The revision also tracks changes to
workflow name and sharing. Save and simulation requests use it to avoid
treating a changed workflow as the snapshot they started with.

## Run with Docker Compose

Docker and Docker Compose are required. From the project directory:

**Existing installation:** Before starting this version, follow
[Migrating from the Docker volume](#migrating-from-the-docker-volume) to copy
your existing database. Otherwise the application will use a separate, empty
database in the new folder.

```shell
mkdir -p docker-data
docker compose up -d --build
docker compose exec backend python -m backend.bootstrap
```

The second command interactively creates the first administrator. Passwords
must have at least 5 characters. There is no default password or public
registration. Open `http://localhost:8080` and sign in. Afterwards, an
administrator can create users, change usernames, roles and passwords, and
delete accounts in **Users**. An account with saved workflows cannot be
deleted until its owner deletes those workflows. Resetting a password signs
that user out of existing sessions. The bootstrap command also ensures two
shared starter workflows are available: **Example: Compound growth** and
**Example: Balance and growing contributions**. It is safe to run bootstrap
again to add missing examples to an existing installation.

The application binds its local port to loopback. Set `LOCAL_PORT` to change
the default port. Docker Compose bind-mounts the project folder `docker-data`
to `/app/data` in the backend container. The database is
`docker-data/app.db` on the host. Rebuilding the image or running
`docker compose down` does not delete this folder. Back up the database
regularly; stop the backend before making a filesystem-level copy of the
database, including any SQLite `-wal` and `-shm` files. Results are not saved.

Workflows are stored in the SQLite `workflows` table when **Save** is clicked.
For local development the default database is `data/app.db`, relative to the
backend's current working directory. That is separate from the Compose database.
Both data folders are excluded from Git and Docker build contexts.

The backend runs as a non-root user, which needs write access to the host
directory and database. On Linux, if access is denied, use `docker compose run
--rm --no-deps backend id` to find its numeric UID and GID and adjust ownership
or permissions on `docker-data` and the database files accordingly.

### Migrating from the Docker volume

The previous Compose setup stored its database in the named volume `app_data`.
Do this **before** running `docker compose up` with the new configuration, while
the old backend container still exists. Do not remove the old volume; it remains
a fallback. Run these commands from the same project directory and Compose
project as before:

1. Find the old backend container and check that `/app/data` is still mounted
   from a named volume (not the new host directory):

   ```shell
   BACKEND="$(docker compose ps -aq backend)"
   docker inspect "$BACKEND" --format '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}} {{.Name}} {{.Source}}{{end}}{{end}}'
   ```

   If this does not show `volume`, stop and locate the old container or volume
   before continuing.

2. Create a **new, empty** destination folder. If this command fails, stop and
   inspect or back up the existing folder rather than overwriting it:

   ```shell
   mkdir docker-data
   ```

   Stop the backend and copy its data directory, including any SQLite
   sidecar files:

   ```shell
   docker stop "$BACKEND"
   docker cp "$BACKEND:/app/data/." ./docker-data/
   ```

   If `docker stop` or `docker cp` fails, do not proceed until the backend is
   stopped and the complete data directory has been copied.

3. Ensure the container's non-root user can write to the directory and files,
   as described above, then start the new configuration:

   ```shell
   docker compose up -d --build
   ```

   Verify that you can sign in and see your workflows. Keep the original
   volume until you have verified the migrated database and a backup.

### Home Lab with Caddy

To create a ZIP for copying the application to the server, run in WSL or Linux:

```shell
sh package-homelab.sh
scp in-expectation-homelab.zip user@server:/path/to/in-expectation/
```

The script requires Python 3 and creates `in-expectation-homelab.zip` in the
project directory. Pass a different output filename as an argument if desired;
an existing ZIP is replaced after the new archive has been created successfully.
The archive contains the application
source and build configuration, **not** `docker-data`, databases, credentials,
or local dependency and build directories. Unpack it on the server with
`unzip -o in-expectation-homelab.zip`; future application updates leave the
server's `docker-data` directory untouched.

For the first deployment, if you want to transfer an existing local database,
stop the source backend and copy the contents of `docker-data` separately
(including any SQLite sidecar files). The Home Lab configuration mounts the
server directory `/home/gecko/estimate_db`. Before copying, check that the
destination is empty and contains no database you need to keep:

```shell
docker compose stop backend
ssh user@server 'mkdir -p /home/gecko/estimate_db'
scp -r docker-data/. user@server:/home/gecko/estimate_db/
```

The database contains account and workflow data; protect it during transfer and
in backups. On later deployments, do not copy it over the server's database.

The standalone Home Lab Compose file expects an existing external Docker
network called `caddy_net`. Run it from the project directory:

```shell
mkdir -p docker-data
docker compose -f docker-compose.homelab.yml up -d --build
docker compose -f docker-compose.homelab.yml exec backend python -m backend.bootstrap
```

The backend runs as a non-root user and needs write access to
`/home/gecko/estimate_db` and its contents; see the permissions note above.
The local Compose configuration instead uses `docker-data/app.db`. If
migrating an existing Home Lab installation from a named volume, follow the
migration instructions above with the appropriate Compose files and copy
destination. In the same directory, the local and Home Lab commands normally
use the same Compose project, so switching configurations recreates the
relevant containers. Do not run separate projects against the same database
directory concurrently.

Connect the existing Caddy container to `caddy_net` and add a site to its
Caddyfile, for example:

```caddyfile
https://estimate {
    tls internal
    reverse_proxy in-expectation:80
}
```

Reload Caddy using your existing deployment procedure. Configure your local DNS
or hosts files so that `estimate` resolves to the Caddy host, and trust Caddy's
internal CA on client devices for HTTPS. The application uses secure session
cookies, so login requires HTTPS. Neither application container publishes a host
port; Caddy reaches the frontend on the external network, while the backend
remains on the private Compose network under the `in-expectation-api` alias.
The unique alias avoids collisions with other stacks using the name `backend`.
Set `CADDY_NETWORK` if your external
network has a different name. This application is intended for a trusted small
deployment, not as a public multi-tenant service; protect public access
appropriately at the reverse proxy.

## Architecture

### High-level view

The local setup exposes the frontend on a loopback port. In the Home Lab,
existing Caddy provides HTTPS and routes traffic to the frontend container;
Nginx inside that container serves the React application and proxies API
requests to the private backend service.

```mermaid
flowchart LR
    User[User / browser]
    Caddy[Existing Caddy<br/>Home Lab only<br/>HTTPS]

    subgraph Compose[Docker Compose]
        Web[Nginx<br/>React app + /api proxy]
        API[FastAPI backend]
        Engine[Monte Carlo engine<br/>NumPy]
        Repos[Persistence repositories<br/>SQLAlchemy]
        SQLite[(SQLite database)]
        Volume[(Host docker-data folder)]
    end

    User -->|Home Lab HTTPS| Caddy
    Caddy -->|HTTP inside trusted network| Web
    User -->|Local loopback HTTP| Web
    Web -->|Static assets| User
    Web -->|/api requests| API
    API -->|Simulate| Engine
    API -->|Users and workflows| Repos
    Repos --> SQLite
    SQLite --> Volume
```

### Component and interaction view

```mermaid
flowchart TB
    subgraph Browser[Browser - React and TypeScript]
        App[App and workspace UI]
        Flow[React Flow graph editor]
        Compile[Graph compiler<br/>graph.ts]
        Client[HTTP client<br/>api.ts]
        Charts[Result views<br/>Recharts + ridgeline SVG]
        App --> Flow
        Flow --> Compile
        App --> Client
        Client --> Charts
    end

    subgraph WebContainer[Frontend container]
        Nginx[Nginx<br/>static files + /api reverse proxy]
    end

    subgraph BackendContainer[Backend container - Python]
        HTTP[FastAPI routes and authentication<br/>main.py]
        Hash[Argon2 password hashing]
        Sim[Simulation evaluator<br/>simulation.py]
        UserRepo[User and session repositories]
        WorkflowRepo[Workflow repository]
        Models[SQLAlchemy models and engine<br/>database.py]
        HTTP --> Hash
        HTTP --> Sim
        HTTP --> UserRepo
        HTTP --> WorkflowRepo
        UserRepo --> Models
        WorkflowRepo --> Models
    end

    subgraph Persistence[Persistent storage]
        DB[(SQLite)]
        Data[(Host docker-data folder)]
        DB --- Data
    end

    Admin[Administrator CLI<br/>backend.bootstrap]
    Admin --> UserRepo
    Compile -->|Graph JSON| Client
    Client -->|HTTP /api| Nginx
    Nginx -->|Proxy requests| HTTP
    Sim -->|Samples and statistics| HTTP
    HTTP -->|Simulation response| Nginx
    Nginx --> Client
    Models --> DB
```

### Technology stack and responsibilities

| Area | Components | Responsibility |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, shadcn/ui | Workspace, forms, controls and application build |
| Graph editor | React Flow (`@xyflow/react`), `graph.ts` | Visual nodes and connections; compile the graph into simulation JSON |
| Results | Recharts and an SVG ridgeline view | Output histograms, summary statistics and distributions over time |
| HTTP boundary | `api.ts`, Nginx, FastAPI | The frontend calls `/api`; Nginx serves the SPA and forwards API traffic to FastAPI |
| Backend | Python, FastAPI, Pydantic | Login, authorization, workflow CRUD and simulation endpoint |
| Simulation | NumPy, `backend/simulation.py` | Seeded Monte Carlo sampling, graph evaluation and loop aggregation |
| Persistence adapter | Repository classes, SQLAlchemy, SQLite | Isolate user, session and workflow persistence from route handlers |
| Identity | Argon2, HTTP-only session cookie | Hash passwords and authenticate requests; access checks happen in the backend |
| Deployment | Docker Compose, frontend Nginx; optional external Caddy | Run the two application containers; Caddy remains the Home Lab TLS proxy |
| Verification | pytest, Vitest, Playwright | Backend/API tests, frontend unit tests and end-to-end browser workflows |

The graph editor sends a serializable workflow graph to the backend. FastAPI
validates the request and authenticated user's access before evaluating it.
The simulation engine returns output samples, statistics and optional loop
histograms; results are returned to the browser and are not persisted.
Workflow and account changes go through repository adapters to SQLite. The
database is kept in the bind-mounted host folder, while the backend port is not published
to the host.

## Local development

Requirements: Python 3.12 or newer, Poetry, Node.js 24 and npm.

```shell
poetry install
poetry run python -m backend.bootstrap
poetry run uvicorn backend.main:app --reload
```

In another terminal:

```shell
cd frontend
npm ci
npm run dev
```

Open the Vite URL. Vite proxies `/api` to `127.0.0.1:8000`; set `API_PROXY`
before starting Vite to use a different backend. The default local database is
`data/app.db`; set `DATABASE_PATH` to use another file. Never use real
credentials in tests or commit them.

## Build a model

Open **Workflows** to import or export saved models. **Export** downloads a
versioned, human-readable JSON file containing the workflow name and graph.
**Import workflow** validates that file and saves it as a new private workflow;
it never overwrites an existing workflow. Shared access is not carried over by
the file, so an imported workflow starts private.

Use the moon/sun button in the header to switch between light and dark themes.
The choice is saved in this browser, independently of individual workflows.
The navigation and workflow actions remain visible while scrolling through results.

1. Add nodes from the palette, configure a selected node on the right, and
   connect output handles to named input handles. Hold Shift and click nodes or
   drag a box to select multiple nodes; drag the selection to move it, or press Delete to
   remove the selection. **Undo one single delete** restores the last deleted nodes and
   connections, including a time loop's step graph, until another edit or
   navigation to a different graph. Each input accepts one connection.
   Use **Copy nodes** and **Paste nodes** (or Ctrl+C/Ctrl+V, Cmd on macOS) to
   duplicate selected nodes and connections between them, including time-loop
   contents. Connections to unselected nodes are not copied. The in-app
   clipboard also works across graphs and workflows until signing out or
   reloading; paste is disabled in read-only workflows.
   The inspector's color swatches give individual nodes a visual color; colors
   are saved with the workflow and do not affect calculations.
   Add and Multiply can be configured with 2–10 inputs in the inspector.
   Unconnected inputs count as 0 for Add and 1 for Multiply, including when all
   inputs are unconnected. Reducing the count asks before removing connections.
2. Connect one or more **Output** nodes to the values to inspect. Name them in
   the inspector. Click **Save** to store the graph; enable **Shared** to let
   other signed-in users view and run it. Use **Make a workflow copy** to save an
   independent private copy of your own or a shared workflow.
3. Choose the sample count (default 1,000; up to 1,000,000), histogram bin
   count and optional seed, then select **Run simulation**. Choose an output in the result panel.
   The generated seed is displayed and retained, so changing the number of bins
   and rerunning uses the same samples.

Use **Rectangle** from the Annotations palette as a resizable background to
visually group nearby nodes; it does not move those nodes or affect calculations.
Add a **Comment** to leave context on the canvas, edit its Markdown in the
inspector, and drag its resize handles to set its size. Markdown is rendered
without raw HTML. Both annotation types have no calculation ports and are
excluded from simulation results.

### Example: finding a partner within ten years

This illustrative model treats each new person as an independent 1% chance of
being a match. It interprets “plus/minus” as one standard deviation: during
years 1–5, the number of people met is Normal(30, 10); during years 6–10, it is
Normal(10, 5). Negative counts are clipped to zero. Counts remain continuous
(they are not rounded to whole people), since the graph editor has no rounding
operation.

The loop tracks the chance of **not** having met a match yet. For a simulated
count of `N` people in a year, that year's no-match probability is `0.99^N`.
Across 10,000 scenarios with seed `20261202`, mean survival after year 10 was
13.79%, giving an estimated 10-year chance of at least one match of about
**86.21%**. The first two screenshots show the outer workflow and its per-year
logic; the result view emphasizes the ridgeline distributions over all 10
years.

**Outer time loop and assumptions**

![The outer ten-year loop, output connections and model assumptions comment.](docs/screenshots/partner-loop-outer.png)

**Per-year calculation inside the loop**

![The step graph selects the yearly people count, clips negative counts and updates survival, with a Markdown explanation.](docs/screenshots/partner-loop-step-logic.png)

**10,000-run result with ridgeline plots**

![Simulation results for 10,000 samples, including the distribution over all ten years.](docs/screenshots/partner-model-result-10000.png)

The input nodes include constants, uniform, normal and exponential
distributions. Normal takes a mean and positive standard deviation and is
unbounded; exponential takes a positive mean. A custom distribution divides
the specified range into five equal-width bins. Nonnegative weights determine
the relative probability of each bin, and sampling within it is uniform.
At least one weight must be positive.

Different distribution nodes are independent. Reusing the same node yields the
same draw for a given simulated path. Comparisons and logical nodes output 0 or
1; **If / then / else** selects a branch separately for each path. The unused
branch is not evaluated for that path. Invalid operations, such as division by
zero, stop the run and identify the node rather than silently discarding paths.
The conditional node takes `condition`, `then value` and `else value` inputs;
its `selected value` output is the then value when the condition is nonzero,
and the else value otherwise.

### Time loops

A **Time loop** repeats its step graph a fixed number of times. Connect an
initial value to every named state input. Double-click the time loop or select
**Open step graph** to edit the
body: each **Loop state** reads its value at the start of the step, and its
corresponding **Next value** output defines the value for the next step.
Updates are simultaneous. The button tooltips explain that the step graph runs
once per time step and that a state carries a value across loop steps.
**Add state** creates an additional state and its matching body nodes. Use
**Loop state result** to expose additional final states; the loop node itself
exposes the state selected as its default output.
Rename a state in the loop's inspector. Its initial-value connection and default
output selection follow the new name, but matching **Loop state** nodes inside
the step graph and **Loop state result** nodes must be renamed manually.
Names must be nonempty and unique within the loop.
Return to the parent graph to connect the result to an **Output** node.

The **Iteration number** node is available in the step graph and returns `1`
for the first execution, `2` for the second, and so on. The initial state before
the loop is step zero; the body is not evaluated there. To add a one-time
maturity payment in year six, compare the iteration number with `6` and use the
condition in an **If / then / else** node to add the payment only in that year.
For 1% annual interest, multiply the balance by `1.01` each step; a payment of
`80,000` made in year six then earns interest in the following years.

Random nodes inside the body are drawn again on every step. To keep an uncertain
value fixed for an entire path, draw it outside the loop and pass it through a
state whose next value is unchanged. Directly exposing a loop or loop-state
result gives a ridgeline plot of that state, including step zero. Curves are
independently scaled and show distributions, not individual trajectories.
Each row reports the number of paths reaching the loop; a condition may mean
that only a subset reaches it. The ridgeline uses 40 bins per step, whereas the
final histogram uses the user-selected count. Its legend marks the mean of
simulated paths and the histogram-estimated median at each step;
the bottom axis shows six value ticks.

Runs use bounded working batches; output samples are held temporarily to compute
exact end statistics. Loop distributions are collected in a second,
reproducible pass, without retaining every path at every step. Runtime depends
on graph complexity, sample count and step count; loops allow up to 1,000
steps. Only one simulation is run at a time; other requests receive a clear
busy message. Reproducibility requires the same workflow, sample count, seed and
application version. Results disappear when the page is reloaded or a new run
is started. Simulation results are estimates, not financial advice.

## Tests

```shell
poetry run python -m pytest tests
cd frontend
npm test
npm run build
```

Browser tests need a running **isolated test instance** with an administrator
account. They create users and workflows in that instance:

```shell
# Set E2E_BASE_URL, E2E_ADMIN_USER and E2E_ADMIN_PASSWORD in the environment.
npm run test:e2e
```

Install the Playwright Chromium browser with `npx playwright install chromium`
if it is not already available. Do not point these tests at a real deployment.
