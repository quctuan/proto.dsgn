# Run a local Docker build

From the proto.dsgn checkout, enter the deployment directory and copy the environment template.

```sh
cd deploy
cp .env.example .env
openssl rand -hex 32
```

Set `OD_API_TOKEN` in `.env` to the generated value. Build from the current checkout and start the service.

```sh
OPEN_DESIGN_IMAGE=proto-dsgn:local docker compose up --build -d
docker compose ps
curl -f http://127.0.0.1:7456/api/health
```

Open [Workbench](http://127.0.0.1:7456/workbench-demo). If prompted, enter `open-design` as the username and the configured token as the password.

See the [daemon data-directory contract](../../AGENTS.md#daemon-data-directory-contract) for project storage and the [local quickstart](../../QUICKSTART.md) for source development.
