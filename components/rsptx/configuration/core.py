"""
Configuring Runestone Servers
=============================

Many things about Runestone servers are configurable. This is the place to change
the configuration for most things.  **Private** things should be configured in the
environment so they are not accidentally committed to Github.
Defaults provided here may be overridden by environment variables `Per <https://fastapi.tiangolo.com/advanced/settings/>`_.
"""

#
#
# Imports
# =======
# These are listed in the order prescribed by `PEP 8`_.
#
# Standard library
# ----------------
from enum import Enum
from functools import lru_cache
import os
from pathlib import Path

# Local application imports
# -------------------------
from rsptx.logging import rslogger
from pydantic_settings import BaseSettings, SettingsConfigDict

# Settings
# ========
# Define the possible bookserver configurations. The values assigned must  be strings, since Pydantic will match these with environment variables.


class BookServerConfig(Enum):
    development = "development"
    test = "test"
    production = "production"


# A enum for the type of database in use.
class DatabaseType(Enum):
    SQLite = 0
    PostgreSQL = 1


class Settings(BaseSettings):
    """
    Pydantic provides a wonderful utility to handle settings.  The beauty of it
    is that you can specify variables with or without default values, and Pydantic
    will check your environment variables in a case-insensitive way. So that
    if you have ``PROD_DBURL``` set in the environment it will be set as the value
    for ``prod_dburl``` in settings.
    This is a really nice way to keep from
    committing any data you want to keep private.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="allow",
    )

    google_ga: str = ""

    # The path to the Runestone application inside web2py.

    runestone_path: Path = Path(os.environ.get("RUNESTONE_PATH", Path.home())).resolve()

    # _`book_path`: specify the directory to serve books from. For now, default to serving from the same place as the Runestone server, since the server uses some of these files.
    book_path: Path = runestone_path / "books"

    # The path to store error logs.
    error_path: Path = Path(os.environ.get("BOOK_PATH", "/usr/books")) / "tickets"

    # Define the mode of operation for the webserver, taken from ``BookServerConfig```. This looks a bit odd, since the string value will be parsed by Pydantic into a Config.
    #
    # .. admonition:: warning
    #
    #    When using an Enum for a configuration setting you cannot compare against
    #    a string.  The value will actually be ``BookServerConfig.development``` or whatever.
    #    Our style will be to compare against the Enum not the ``.name`` attribute.
    #

    server_config: str = "development"

    # server_config is the master make sure everything else matches it
    # can be overriden from the Settings constructor. which we do using
    # the server_config environment variable
    book_server_config: BookServerConfig = BookServerConfig.development

    # Database setup: this must be an standard (synchronous) connection; for example:
    #
    # - ``sqlite:///./runestone.db``
    # - ``postgresql://postgres:bully@localhost/runestone``
    dburl: str = f"sqlite:///{runestone_path}/runestone.db"
    dev_dburl: str = f"sqlite:///{runestone_path}/runestone_dev.db"
    test_dburl: str = f"sqlite:///{runestone_path}/runestone_test.db"

    # Given a sync database URI, return its async equivalent.
    @staticmethod
    def _sync_to_async_uri(sync_uri: str) -> str:
        return sync_uri.replace("sqlite://", "sqlite+aiosqlite://", 1).replace(
            "postgresql://", "postgresql+asyncpg://", 1
        )

    # Determine the synchronous database URL based on the ``book_server_config`` and the dburls above.
    @property
    def _sync_database_url(self) -> str:
        return {
            "development": self.dev_dburl,
            "test": self.test_dburl,
            "production": self.dburl,
        }[self.server_config]

    # Return the async equivalent of the URI from ``sync_database_url``.
    @property
    def database_url(self) -> str:
        return self._sync_to_async_uri(self._sync_database_url)

    # Determine the database type from the URL.
    @property
    def database_type(self) -> DatabaseType:
        dburl = self.database_url
        if dburl.startswith("sqlite"):
            return DatabaseType.SQLite
        elif dburl.startswith("postgresql"):
            return DatabaseType.PostgreSQL
        else:
            raise RuntimeError(f"Unknown database type; URL is {dburl}.")

    # Setting db_echo to True makes for a LOT of sqlalchemy output - it gives you the SQL for every query!
    db_echo: bool = False

    # Connection pool sizing. These apply to the PostgreSQL engines only; SQLite
    # uses SQLAlchemy's default pool, which does not accept these arguments.
    #
    # When the servers talk to PostgreSQL through pgbouncer in ``transaction``
    # pool mode -- the production configuration -- a slot in the pool below is a
    # cheap client connection that pgbouncer multiplexes onto its much smaller
    # set of real server connections. Sizing these generously therefore costs
    # very little, and a pool that is too small shows up as
    # ``QueuePool limit of size N overflow M reached`` under perfectly ordinary
    # load. Without pgbouncer, ``db_pool_size + db_max_overflow`` per server
    # process is the real ceiling on backends and must stay well under
    # PostgreSQL's ``max_connections``.
    db_pool_size: int = 10
    db_max_overflow: int = 20

    # How long a request waits for a free connection before giving up. The
    # SQLAlchemy default is 30 seconds, which converts pool exhaustion into a
    # request that hangs for half a minute and then fails anyway. Failing fast
    # keeps the event loop moving and makes the problem obvious in the logs.
    db_pool_timeout: int = 10

    # Recycle connections after this many seconds. Guards against a connection
    # that has been idle long enough for pgbouncer, a load balancer or a NAT
    # table to have dropped it out from under us.
    db_pool_recycle: int = 1800

    # The synchronous engine backs the pandas-based reports. It serves far fewer
    # requests than the async engine, so it gets a smaller pool of its own.
    db_sync_pool_size: int = 5
    db_sync_max_overflow: int = 10

    # Book server only. Compiled book pages are cached on disk as Jinja bytecode
    # (see ``rsptx.book_server_api.routers.books``), roughly 1.03x the size of
    # each page's HTML. Nothing in Jinja evicts, so a long-lived container tends
    # toward the size of every page it has ever served -- about 1.1GB for the
    # current corpus. This is the budget the pruner keeps it under; set it to 0
    # to disable pruning and let the cache grow.
    book_template_cache_mb: int = 512

    @property
    def pool_settings(self) -> dict:
        """Return the pool keyword arguments for ``create_engine``.

        Empty for SQLite, whose default pool rejects ``pool_size`` and friends.
        Callers splat this into the engine constructor rather than passing the
        arguments unconditionally and catching the resulting error, so a genuine
        misconfiguration is not silently downgraded to a default-sized pool.

        :return: kwargs suitable for ``create_engine``/``create_async_engine``.
        :rtype: dict
        """
        if self.database_type == DatabaseType.SQLite:
            return {}
        return dict(
            pool_size=self.db_pool_size,
            max_overflow=self.db_max_overflow,
            pool_timeout=self.db_pool_timeout,
            pool_recycle=self.db_pool_recycle,
            pool_pre_ping=True,
        )

    @property
    def sync_pool_settings(self) -> dict:
        """``pool_settings`` with the smaller sizes used by the sync engine.

        :return: kwargs suitable for ``create_engine``.
        :rtype: dict
        """
        settings_dict = self.pool_settings
        if not settings_dict:
            return {}
        settings_dict["pool_size"] = self.db_sync_pool_size
        settings_dict["max_overflow"] = self.db_sync_max_overflow
        return settings_dict

    # The docker-compose.yml file will set the REDIS_URI environment variable
    redis_uri: str = "redis://localhost:6379/0"

    # Select normal mode or a high-stakes assessment mode (for administering a examination). In this mode, answers to supported question types are not shown.
    is_exam: bool = False

    # The admin server serves the canonical login page. Unauthenticated browser
    # (page) requests are redirected here by the shared exception handler.
    # Override with the LOGIN_URL environment variable if needed.
    login_url: str = "/admin/auth/login"

    # Base URL for the author server. On runestone.academy the author server runs
    # on its own host, separate from the pool of worker servers that serve books,
    # assignments and admin, so this must be absolute -- a root-relative path
    # would land on a worker, which does not run the author server. Deployments
    # that run everything behind a single proxy (docker compose, self-hosted)
    # should set ``AUTHOR_SERVER_URL=/author`` so the links stay on their host.
    # No trailing slash; callers append the path they want.
    author_server_url: str = "https://author.runestone.academy/author"
    landing_page_url: str = "https://landing.runestone.academy"

    # Root URL of the SageCell server that runs Sage cells on our own pages
    # (assignments, the question editor, the builder). The proxy serves it at
    # /sagecell/ (see projects/caddy/Caddyfile), so the browser stays
    # same-origin and never needs to reach the SageCell host itself. PreTeXt
    # books built for Runestone use the same path. Must end with a slash;
    # set SAGECELL_URL=https://sagecell.sagemath.org/ when no proxy is in front.
    sagecell_url: str = "/sagecell/"

    # LLM providers for the AI features (CodeTailor, peer instruction). A course
    # calls the provider it has an API token for (add_token.html); a course with
    # tokens for several uses the first one in ``llm_provider_order``. Each
    # provider serves the OpenAI chat completions API. Override any of these
    # with the matching env var, e.g. ``LLM_MODEL_UMGPT=gpt-4.1-mini`` (dicts
    # and lists as JSON, e.g. ``LLM_MODEL_PARAMS='{}'``).
    llm_provider_order: list[str] = ["umgpt", "openai"]
    llm_base_url_openai: str = "https://api.openai.com/v1"
    llm_model_openai: str = "gpt-5-nano"
    llm_base_url_umgpt: str = "https://api.toolkit.umgpt.umich.edu/v1"
    # PI_OPENAI_MODEL is peer instruction's older name for this setting
    llm_model_umgpt: str = (
        os.environ.get("PI_OPENAI_MODEL", "").strip() or "gpt-4o-mini"
    )
    # A feature that needs a different model on some provider, as
    # {feature: {provider: model}}. Peer instruction sends ``temperature``,
    # which GPT-5 models reject, so on OpenAI it stays on its older model.
    llm_feature_models: dict[str, dict[str, str]] = {
        "peer": {
            "openai": os.environ.get("PI_OPENAI_MODEL", "").strip() or "gpt-4o-mini"
        },
        # Explain in Plain English generates code at temperature 0 (Smith &
        # Zilles used gpt-4.1-mini), so it also needs a non-GPT-5 model.
        "eipe": {"openai": "gpt-4.1-mini"},
    }
    # Extra parameters sent with every request to a model, as {model: params}.
    # ``verbosity`` is a GPT-5 option; other models reject it.
    llm_model_params: dict[str, dict] = {"gpt-5-nano": {"verbosity": "low"}}

    # Public-facing host used to build absolute URLs (e.g. course links in
    # emails). Populated from the matching environment variables by
    # pydantic-settings. In production set ``LOAD_BALANCER_HOST`` (preferred,
    # behind a load balancer that terminates TLS) or ``RUNESTONE_HOST``. A
    # non-empty ``CERTBOT_EMAIL`` indicates a single-server deployment is
    # serving HTTPS.
    load_balancer_host: str = ""
    runestone_host: str = "localhost"
    certbot_email: str = ""
    caddy_site_address: str = ""

    @property
    def server_url(self) -> str:
        """Return the public base URL (scheme + host) for this deployment.

        Prefers ``LOAD_BALANCER_HOST``; otherwise falls back to
        ``RUNESTONE_HOST``, using HTTPS only when ``CERTBOT_EMAIL`` indicates
        certificates are configured. This mirrors the ``websocket_url``
        resolution in the web2py models.

        :return: The base URL, e.g. ``https://runestone.academy``.
        :rtype: str
        """
        if self.load_balancer_host:
            return f"https://{self.load_balancer_host}"
        if self.caddy_site_address:
            return self.caddy_site_address
        scheme = "https" if self.certbot_email or self.caddy_site_address else "http"
        return f"{scheme}://{self.runestone_host}"

    @property
    def server_protocol(self) -> str:
        """Return the scheme (protocol) for this deployment.

        Similar to above but only stores the scheme.

        :return: The scheme, e.g. ``https://``.
        :rtype: str
        """
        if self.load_balancer_host:
            return "https://"
        if self.caddy_site_address:
            return "https://"
        return "https://" if self.certbot_email else "http://"

    # Configure ads. TODO: Link to the place in the Runestone Components where this is used.
    adsenseid: str = ""
    num_banners: int = 0
    serve_ad: bool = False
    academy_mode: bool = True
    lti_only_mode: bool = False

    # Anonymous usage telemetry. The book server periodically sends a small,
    # anonymous check-in to ``telemetry_url`` so we can count Runestone installs
    # worldwide and the books they serve. It contains NO personal data (no
    # usernames, emails, answers, or grades) and NO IP-based location -- only a
    # random per-install id, the version, the self-declared region/institution
    # below, the list of base courses served, and bucketed counts.
    # This is opt-out: set ``TELEMETRY_ENABLED=false`` to disable it entirely.
    telemetry_enabled: bool = True
    telemetry_url: str = "https://runestone.academy/admin/telemetry/checkin"
    # High-level, self-declared location (e.g. a country or continent). Left
    # blank means "unspecified" -- we never derive location from your IP.
    telemetry_region: str = ""
    # Optional, self-declared institution name to associate with this install.
    telemetry_institution: str = ""

    # This is the secret key used for generating the JWT token.
    jwt_secret: bytes = b"supersecret"
    fernet_secret: bytes = b"6M7llOz2ztmNV_5dZ0rOsODNACMkRLLMDb9K1MLw91w="

    # This is the private key web2py uses for hashing passwords.
    @property
    def web2py_private_key(self) -> str:
        """Get the web2py private key.
        Prefer to get it from the environment.  This allows us to avoid introducing a secret
        into the codebase, and it also avoids the need to mount a volume to the container to
        store the key in a file.

        :return: The web2py private key.
        :rtype: str
        """

        # Put the cache here; above the def, it produces ``TypeError: unhashable type: 'Settings'``.
        @lru_cache
        def read_key():
            key_file = Path(self.runestone_path, "private", "auth.key")
            if key_file.exists():
                with open(key_file, encoding="utf-8") as f:
                    return f.read().strip()
            else:
                rslogger.warning(
                    "No Key file OR WEB2PY_PRIVATE_KEY -  will default to settings.jwt_secret"
                )
                if isinstance(self.jwt_secret, bytes):
                    return self.jwt_secret.decode("utf-8")
                return self.jwt_secret

        key = os.environ.get("WEB2PY_PRIVATE_KEY", None)
        if key:
            return key
        else:
            return read_key()

    # if you want to reinitialize your database set this to ``Yes``.
    # All data in the database will be lost! This will only work for
    # development and test ``book_server_config`` settings.
    drop_tables: str = "No"

    # needed for using Spaces / AWS S3 for file uploads
    # see
    spaces_key: str = "key"
    spaces_secret: str = "secret"
    region: str = "nyc3"  # this is the DO data center or AWS region
    bucket: str = "runestonefiles"

    log_level: str = "DEBUG"

    jobe_key: str = ""
    jobe_server: str = "http://jobe"

    email_sender: str = "secure@mg.runestone.academy"
    mailgun_api_key: str = ""
    mailgun_domain: str = "mg.runestone.academy"
    email_from: str = "support@runestone.academy"
    email_login: str = ""
    email_server: str = "smtp.mailgun.org:587"

    # Problem reporting. When a student submits the "Report a Problem" form on
    # the admin server, the report is filed as a GitHub issue in
    # ``github_issue_repo`` using ``github_token``. The token needs only the
    # ``issues:write`` (or classic ``repo``) scope on that repository. Leave the
    # token blank to disable the feature (the form will report it is
    # unavailable). Keep the token in the environment -- never commit it.
    github_token: str = ""
    github_issue_repo: str = "RunestoneInteractive/rs"


settings = Settings(book_server_config=os.environ.get("SERVER_CONFIG", "development"))
