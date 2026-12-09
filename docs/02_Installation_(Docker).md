<h1 id="installation_(docker)"> Installation (Docker) </h1>

The quickest way to start is with Docker.
If you don't have Docker installed, please follow the official
<a href="https://docs.docker.com/engine/install/" target="_blank">Docker installation guide</a>

Download the source code:

```bash
git clone https://github.com/prostgles/ui.git
cd ui
```

Start the application:

```docker-compose.sh
docker compose up -d --build
```

Once running, Prostgles UI will be available at [localhost:3004](http://localhost:3004)

### Workflow file inputs

Electron enables local file and folder inputs by default. To enable them in a Compose deployment, set `PROSTGLES_WORKFLOW_INPUT_ROOT` in `.env` to an existing, dedicated absolute directory on the Docker host. Select files under `/workflow-inputs` in the app. Workflows can read or modify selected paths according to their declared access mode. For a server running directly on the host, select paths under the configured directory itself.

Registered services and sandbox workflows use a private Docker broker in CLI-generated Compose deployments and in the repository's `docker-mcp` profile. Only the broker mounts the host Docker socket. Workflow Dockerfiles still build on the host Docker engine, and sandbox CPU and memory limits apply to the running job. To upgrade an existing CLI deployment, apply the generated `Dockerfile` and `compose.yaml` together, then rebuild and recreate the containers.

### Initial Setup & Authentication

When first launching Prostgles UI, an admin user will be created automatically:

- If `PRGL_USERNAME` and `PRGL_PASSWORD` environment variables are provided, an admin user is created with these credentials.
- Otherwise, a passwordless admin user is created.
  It gets assigned to the first client that accesses the app.
  Subsequent clients accessing the app will be rejected with an appropriate error message detailing that the passwordless admin user has already been assigned.

To setup multiple users, the passwordless admin user must be converted to a normal admin account by setting up a password.
This will allow accessing /users page where you can manage users.

Users login using their username and password. Two-factor authentication is provided through TOTP (Time-based One-Time Password) and can be enabled in the account section.

Email and third-party (OAuth) authentication can be configured in Server Settings section. It allows users to register and log in using their email address or third-party accounts like Google, GitHub, etc.
