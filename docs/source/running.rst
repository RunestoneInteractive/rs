Running a Runestone Server
==========================

Maybe you just want to run your own server for a small course. Maybe you are an author who just wants to preview what your book will look like in Runestone.  (Hint:  Its going to look very much like the plain html, unless you have Java, C or C++ code) Or maybe you are interested in getting involved in the development of the Runestone tools, but want to experiment first.  This document will help you get started without having to install a lot of software on your own machine, or having to worry about setting up a web server or database or any development environment.  This will work for both linux and macOS on Apple Silicon or Intel based machines.  It will also work on Windows, but you will need to install WSL2 and Docker Desktop for Windows.

Prerequisites
-------------

Before running the setup script, you need:

**Required:**

- **Docker Desktop** with Docker Compose 2.20.2 or later (current version: 2.38.2)
  
  - Download from https://docs.docker.com/compose/install/
  - The Docker Desktop installer should match your machine (e.g., if you are on a Windows machine, download Docker Desktop for Windows).
  - Sign in to Docker Desktop when prompted on first launch. Signing in keeps your file sharing path settings saved across restarts. If you skip sign-in, Docker may lose your shared folder configuration each time it closes.
  - Make sure Docker Desktop is running before starting the setup
  - For Windows: Enable WSL2 integration in Docker Desktop (Settings → Resources → WSL Integration)
  - All paths should use a Linux-style directory format rather than Windows paths (especially if you plan to contribute directly to Runestone Academy).
  - **Important**: Configure file sharing in Docker Desktop (Settings → Resources → File Sharing) to include the directory where you'll create your Runestone configuration and your ``BOOK_PATH`` directory. Without this, Docker won't be able to access your book files.

- **WSL2** (Windows users only)
  
  - The script must run from a WSL2 terminal (Ubuntu, Debian, etc.)
  - Do not use PowerShell or Command Prompt

- **bash** (Linux and macOS have this by default, but...)

  - The script uses features of bash introduced in version 5.0 so make sure you have a compatible version (Linux typically has this, macOS may require installing a newer version via `Homebrew <https://brew.sh>`_)

**Optional:**

- **Git** - Only needed if you want to clone book repositories

  - Most users will want to add books, so this is recommended
  - You can install it later if you skip book setup initially

You will also be asked for a ``BOOK_PATH`` — a directory on your machine where
your books will live. Create it before you start; the next section walks through
it, and Step 3 of :ref:`how-setup-works` explains it in full.

Quick Start
-----------

**Before you run the setup command:**

#. Make sure you have the prerequisites installed (see above).

#. **Make sure Docker Desktop is running.** The setup script starts containers
   immediately and cannot do anything without it.

#. Create the directory where your books will live. This becomes your
   ``BOOK_PATH``:

   .. code-block:: bash

      mkdir -p ~/runestone/books

   This creates the directory at ``/home/<youruser>/runestone/books``. Use that
   full path when the script asks for your books path, and when adding the
   directory to Docker's file sharing settings.

   Windows users: run this in your WSL2 terminal (Ubuntu), **not** in File
   Explorer or PowerShell. Everything must stay in the Linux filesystem.

#. Change into the directory where you want the configuration files created.
   The parent of your books directory is a good choice:

   .. code-block:: bash

      cd ~/runestone

#. Windows users: run the setup from a WSL2 terminal, not PowerShell or Command
   Prompt.

Then get Runestone running with a single command:

.. code-block:: bash

   bash <(curl -fsSL https://raw.githubusercontent.com/RunestoneInteractive/rs/main/init_runestone.sh)

The script will guide you through an interactive setup process, asking questions along the way to configure your Runestone server.

.. note::

   **If you plan to contribute to a book**, answer ``n`` when the script offers
   to add a book. The script clones the book's upstream repository, which leaves
   you unable to push your changes. Instead, fork the book on GitHub first, then
   clone your fork into your ``BOOK_PATH`` directory yourself:

   .. code-block:: bash

      cd ~/runestone/books
      git clone https://github.com/<your-username>/<book-repo>.git

   Then register and build it with ``rsmanage addbookauthor`` and
   ``rsmanage build``, as described in Step 7 of :ref:`how-setup-works`.

**After setup completes:**

- Access your server at http://localhost
- Log in with username: ``testuser1``, password: ``xxx``
- Check ``init_runestone.log`` if you encounter any issues

Managing Your Server
--------------------

**Stopping and Starting:**

- Stop the server: ``docker compose stop``
- Start the server: ``docker compose start``
- Restart services: ``docker compose restart``
- Shut down and remove containers: ``docker compose down`` (database data is preserved on the ``postgres_data`` named volume)
- Shut down and remove volumes (WARNING: deletes all data, including the database): ``docker compose down -v``

**Viewing Logs:**

To view logs from all services: ``docker compose logs -f``

**Common Management Tasks:**

- Add another book: ``docker compose run --rm rsmanage rsmanage addbookauthor``
- Build a book: ``docker compose run --rm rsmanage rsmanage build <bookname>``
- Build a PreTeXt book: ``docker compose run --rm rsmanage rsmanage build --ptx <bookname>``
- Create a course: ``docker compose run --rm rsmanage rsmanage addcourse``
- Add an instructor to a course: ``docker compose run --rm rsmanage rsmanage addinstructor``

Customizing Your Configuration
------------------------------

Treat ``docker-compose.yml`` as a managed file that you do **not** edit: it is
replaced wholesale when you run ``./init_runestone.sh update``, so any changes
you make directly to it will be lost. Most settings should go in your ``.env``
file instead.

For anything ``.env`` cannot express (extra services, additional ports or
volumes, image overrides, etc.), create a ``docker-compose.override.yml`` file
next to ``docker-compose.yml``. Docker Compose automatically merges it on top of
the base file every time you run ``docker compose`` -- no extra flags needed --
and ``./init_runestone.sh update`` never touches it, so your customizations
survive updates.

A starting template is provided as ``docker-compose.override.yml.sample``; copy
it to get going:

.. code-block:: bash

   cp docker-compose.override.yml.sample docker-compose.override.yml

For example, to raise the log level of the book server and publish an extra
port:

.. code-block:: yaml

   # docker-compose.override.yml
   services:
     book:
       environment:
         - LOG_LEVEL=DEBUG

Note how Compose merges the two files: scalars and maps from the override win,
but most sequences (``ports``, ``volumes``, list-form ``environment``) are
**appended** to the base values rather than replacing them. So an override
``ports:`` entry adds a published port; it does not remove the ones defined in
``docker-compose.yml``.

Updating Runestone
-------------------

We regularly push out updates to all of the Runestone services. The
recommended way to update is:

.. code-block:: bash

   ./init_runestone.sh update

This refreshes your ``docker-compose.yml`` (and ``sample.env``) to the latest
version, backs up the previous copies, pulls the matching images, restarts the
services, and then checks for and applies any pending database migrations
(prompting before it does). Your ``.env`` is never touched. Keeping
``docker-compose.yml`` in sync
matters: newer images may expect changes in that file, so a plain
``docker compose pull`` alone can leave you with a mismatched configuration. To
catch that case, the stack runs a ``preflight`` check at startup and refuses to
come up with a clear message if your ``docker-compose.yml`` is older than the
images require.

If you prefer to update manually (note this does **not** refresh
``docker-compose.yml``):

.. code-block:: bash

   docker compose pull
   docker compose run --rm rsmanage check-db-migrations.sh
   docker compose stop # or use down IF you run you DB outside of Docker
   docker compose up -d

If database migrations are required, the ``check-db-migrations.sh`` script will prompt you to run them.
The command to update the database is:

.. code-block:: bash

   docker compose run --rm rsmanage alembic upgrade head

**Troubleshooting:**

If migrations still fail after that — usually because the database and Alembic
disagree about which revision is current — mark the database as being at the
latest revision and confirm it:

.. code-block:: bash

   docker compose run --rm rsmanage alembic stamp head
   docker compose run --rm rsmanage alembic current

The second command should print the current revision with ``(head)`` next to it.
If it does, the mismatch is resolved.

If you used the automated setup script (``init_runestone.sh``), check the ``init_runestone.log`` file in the rs directory for detailed information about the setup process. This log can help diagnose any issues that occurred during initialization.

For database issues, you can reset the database by running ``docker compose down -v`` to remove all volumes, then re-run the initialization steps (either manually or via ``./init_runestone.sh``).

One-time step: rename reading pages (upgrading from 9.4.8 or earlier)
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

**Who needs this:** anyone running their own server with PreTeXt books and
existing courses. RST books are not affected, and a new installation has nothing
to rename.

Reading pages used to be named by their titles, such as
``Introduction/Objectives``, which two books can share. Releases after 9.4.8 name
them by book and section, such as ``cppds2/introduction_objectives``. The command
below renames your existing pages and moves students' reading grades with them. It
is not a database migration, so ``./init_runestone.sh update`` does not run it for
you.

Your server keeps working until you run it, so you can wait for a quiet time. Do
not build books with an older version afterwards: that puts the old names back and
separates the pages from their grades.

#. **Update everything first.** Run ``./init_runestone.sh update``. If you also run
   the author server, update it and its worker too:

   .. code-block:: bash

      docker compose --profile author pull author worker
      docker compose --profile author up -d author worker

   If you run Runestone on several hosts, or build books with ``rsmanage`` or
   ``rsadmin`` installed outside Docker, update all of those as well.

#. **Back up your database.** If you use the ``db`` container that comes with
   Runestone:

   .. code-block:: bash

      docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > before_rename.sql

   Otherwise run ``pg_dump`` against your own database server. The backup contains
   student data, so store it accordingly.

#. **Preview the changes.** This writes nothing:

   .. code-block:: bash

      docker compose run --rm rsmanage rsmanage rename-page-questions --dry-run

   You get one summary line per book, plus details for pages that need attention:

   - ``merged duplicate``: the book had more than one entry for a section. They are
     combined, and their assignments and grades are kept. No action needed.
   - ``grade(s) LEFT``: the student already has a grade under the new name. That
     grade is kept and the old one stays under the old name.
   - ``their grades were NOT moved``: a course based on a different book assigned
     this page. Check those courses' reading grades by hand.
   - ``NOT RENAMED``: the page was skipped, for the reason shown. Please ask us
     about it before you continue.

#. **Rename the pages** when students are unlikely to be reading. A page that is
   open in a browser during the rename can save its score under the old name.

   .. code-block:: bash

      docker compose run --rm rsmanage rsmanage rename-page-questions

   It asks for confirmation. All the changes are made together, so if it fails,
   nothing is changed and you can run it again.

#. **Check the result.** Run the ``--dry-run`` command again; it should say
   ``Nothing to rename.`` Then open an assignment with readings in the grader. The
   readings should appear with their chapter and section titles, and with their
   grades.

To go back to an older release after renaming, restore the backup from step 2.
Anything saved since the backup will be lost.

Developer Setup (From Cloned Repository)
-----------------------------------------

If you're planning to contribute to Runestone development or want the source code locally, you need to fork the repository before you clone the repository: 

.. code-block:: bash

   git clone https://github.com/RunestoneInteractive/rs.git
   cd rs
   ./init_runestone.sh

The script will detect that ``docker-compose.yml`` and ``sample.env`` already exist and run in "traditional mode" without downloading files. All the same setup steps occur — you just have the source code available for development.

**Why clone the repository?**

- You want to modify Runestone server code
- You're contributing features or bug fixes
- You need to build Docker images locally instead of using pre-built ones
- You want to run tests or use additional development tools

For most users just running a Runestone server, cloning the repository is not necessary.

**For full development environment setup** (building from source, running tests, etc.), see the :doc:`developing` documentation.

.. _how-setup-works:

How the Setup Script Works
---------------------------

The automated setup script performs several steps to get Runestone running. Understanding these steps can help you troubleshoot issues and better understand how Runestone works.

**Step 1: Platform Detection and Prerequisite Validation**

The script first detects your operating system (Linux, macOS, or Windows WSL2) and validates:

- Docker is installed and running
- Docker Compose version is 2.20.2 or later  
- Git is installed (optional, but will warn if missing)
- On Linux (non-WSL), checks if you're in the docker group

**Step 2: Configuration File Setup**

The script determines if you're running in "standalone mode" or "traditional mode":

- **Standalone mode**: If ``docker-compose.yml`` and ``sample.env`` don't exist in the current directory, the script downloads them from the GitHub repository
- **Traditional mode**: If you've cloned the repository, it uses the existing files

This allows the script to work whether you've cloned the repo or are starting from scratch.

**Step 3: Environment Configuration (BOOK_PATH)**

The script creates a ``.env`` file and prompts you to configure ``BOOK_PATH`` — the directory where your Runestone books will be stored.

**What is BOOK_PATH?**

- A directory on your host machine (not inside Docker) where book source code lives
- This directory is mounted into Docker containers so they can access and build your books
- Example paths: ``~/runestone/books``, ``/home/username/books``, ``C:\Projects\books`` (Windows)

**Windows path handling:**

If you're on WSL2, you can provide paths in Windows format (``C:\Projects\books``) and the script automatically converts them to WSL format (``/mnt/c/Projects/books``).

**What happens to BOOK_PATH:**

- If the directory doesn't exist, the script offers to create it
- The path is saved to ``.env`` so Docker knows where to find your books
- You'll use this directory later when cloning book repositories

**Docker Desktop users:** Make sure this directory is shared with Docker. Go to Docker Desktop → Settings → Resources → File Sharing and add your ``BOOK_PATH`` directory to the list. This allows the Docker containers to access and build your books.

**Step 4: Docker Image Pulling**

The script runs ``docker compose pull`` to download pre-built Docker images from GitHub Container Registry (ghcr.io).

**What are these images?**

Runestone uses a microservices architecture with multiple servers:

- ``db`` - PostgreSQL database server
- ``book_server`` - Serves interactive textbook content
- ``assignment_server`` - Handles assignments and grading
- ``rsmanage`` - Management tools for books and courses
- Several other services for authentication, logging, etc.

These images are pre-built, so you don't need the Runestone source code to run the server.

**Step 5: Database Initialization**

The script starts the PostgreSQL database container (``docker compose up -d db``) and initializes it with the Runestone schema (``rsmanage initdb``).

**What gets created:**

- Database tables for users, courses, books, assignments, responses, etc.
- Test user accounts including ``testuser1`` (password: ``xxx``)
- A base course and library entry for ``PTXSB``, the PreTeXt sample book (``testuser1`` is enrolled in it). Other books get their base course when you register them

This is the foundation that stores all your course data.

**Step 6: Start All Services**

The script starts all Runestone services (``docker compose up -d``), including:

- Web servers (book server, assignment server, etc.)
- Background workers for processing tasks
- An nginx reverse proxy to route requests

The services communicate with each other and the database to provide the full Runestone experience.

**Step 7: Book Setup (Optional)**

If you choose to add a book, the script:

#. **Clones the repository**: Downloads the book source code to your ``BOOK_PATH`` directory (e.g., ``git clone https://github.com/RunestoneInteractive/overview.git``)

#. **Registers the book**: Adds the book to the database using ``rsmanage addbookauthor``, creating a "base course" record associated with your user account

#. **Builds the book**: Runs ``rsmanage build`` to convert the book source (RST or PreTeXt) into interactive HTML with embedded questions, visualizations, and other Runestone features

**Base course vs. teaching course:**

- A "base course" is the master version of the book content
- When teaching a class, you create a separate course that references the base course
- This allows multiple instructors to teach from the same book with different settings

**Step 8: Course Creation (Optional)**

If you choose to create a course, the script runs ``rsmanage addcourse`` which:

- Creates a new course record in the database
- Links it to a base course (book)
- Sets up the course configuration (term dates, public/private status, etc.)
- Allows you to enroll students and manage assignments

Students will register for your course and use the book content within that course context.

**Setup Complete!**

After these steps, your Runestone server is fully operational and accessible at http://localhost.

