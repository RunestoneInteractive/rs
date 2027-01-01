#
# rsmanage -- utility commands to help manage a Runestone Server
#
#
# There is no real reason for this command line utility to be async, but
# because all of our database access functions are written for use with
# async database access we do it anyway so we can get better code reuse.
# Thankfully Asyncclick is a wrapper around
# click that allows you to declare your subcommand functions async.
#

# Standard library imports

import asyncclick as click
from collections import Counter
import csv
import datetime
from datetime import timezone
import json
import os
import re
import shutil
import sys
import subprocess

# third party imports
import redis
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from psycopg2.errors import UniqueViolation
import psycopg2
from psycopg2.sql import Identifier, SQL

# our own package imports

from rsptx.db.crud import (
    backfill_user_interactions,
    build_checkin_payload,
    set_last_sent,
    copy_course_attributes,
    create_initial_courses_users,
    create_book_author,
    create_course,
    create_course_attribute,
    create_domain_approval,
    create_editor_for_basecourse,
    create_instructor_course_entry,
    create_library_book,
    create_user_course_entry,
    delete_course_completely,
    delete_user,
    fetch_retired_questions,
    unretire_question_by_name,
    fetch_all_course_attributes,
    fetch_assignments,
    fetch_assignment_by_name,
    fetch_assignment_questions,
    fetch_backfill_bounds,
    fetch_course,
    fetch_courses_by_start_date,
    fetch_courses_for_user,
    fetch_course_by_id,
    fetch_course_enrollment_stats,
    fetch_course_instructors,
    fetch_group,
    fetch_instructor_courses,
    fetch_library_book,
    fetch_one_assignment,
    fetch_unused_library_books,
    fetch_users_for_course,
    fetch_membership,
    fetch_user,
    create_user,
    create_group,
    create_membership,
    is_author,
    is_editor,
    update_user,
    update_library_book,
)
from rsptx.db.models import CoursesValidator, AuthUserValidator, DomainApprovals
from rsptx.db.async_session import init_models, term_models
from rsptx.configuration import settings
from rsptx.cl_utils.core import load_project_dotenv
from rsptx.response_helpers.core import canonical_utcnow

# NOTE: rsptx.build_tools.core (pulls sphinx + fastapi) and rsptx.data_extract
# (pulls pandas) are heavy imports used by only one subcommand each. They are
# imported lazily inside those commands to keep startup fast for every other
# subcommand.


class Config(object):
    def __init__(self):
        self.verbose = False


pass_config = click.make_pass_decorator(Config, ensure=True)

# configuration
REQ_ENV = [
    "SERVER_CONFIG",
    "DBURL",
    "WEB2PY_PRIVATE_KEY",
    "JWT_SECRET",
    "BOOK_PATH",
    "FERNET_SECRET",
]
OPT_ENV = [
    "DC_DEV_DBURL",
    "DC_DBURL",
    "LTI1P3_PRIVATE_KEY",
    "LTI1P3_PUBLIC_KEY",
]
APP = "runestone"
APP_PATH = f"applications/{APP}"
DBSDIR = f"{APP_PATH}/databases"
BUILDDIR = f"{APP_PATH}/build"
PRIVATEDIR = f"{APP_PATH}/private"


@click.group()
@click.option("--verbose", is_flag=True, help="More verbose output")
@click.option("--if_clean", is_flag=True, help="only run if database is uninitialized")
@pass_config
async def cli(config, verbose, if_clean):
    """Type subcommand --help for help on any subcommand"""

    checkEnvironment()

    conf = settings.server_config
    config.dburl = settings.database_url

    # DAL uses "postgres:", while SQLAlchemy (and the PostgreSQL spec) uses "postgresql:". Fix.
    remove_prefix = "postgres://"
    if config.dburl.startswith(remove_prefix):
        config.dburl = f"postgresql://{config.dburl[len(remove_prefix):]}"

    config.conf = conf
    config.dbname = re.match(r"postgres.*//.*?@.*?/(.*)", config.dburl).group(1)
    config.dbhost = re.match(r"postgres.*//.*?@(.*?)/(.*)", config.dburl).group(1)

    click.echo(f"Using configuration: {conf}")
    click.echo(f"Using database: {config.dbname}")

    if conf != "production":
        config.dbuser = re.match(
            r"postgres.*//(.*?)(:.*?)?@(.*?)/(.*)", config.dburl
        ).group(1)
    else:
        config.dbuser = re.match(
            r"postgres.*//(.*?):(.*?)@(.*?)/(.*)", config.dburl
        ).group(1)

    config.dbpass = os.environ.get("POSTGRES_PASSWORD")
    if verbose:
        echoEnviron(config)

    # The eager connection check is a redundant round-trip on the happy path
    # (every DB command opens its own connection and surfaces failures anyway).
    # Only run it when --verbose is requested, or when --if_clean needs the DB
    # up front, so it stays available for diagnosing env/DB issues.
    if verbose or if_clean:
        check_db_connection(config)
    if if_clean:
        count = check_db_for_useinfo(config)
        if count != 0:
            click.echo("The database is already inititlized Exiting")
            sys.exit()

    click.echo("\n-----------")
    config.verbose = verbose


def check_db_connection(config):
    # check to see if we can connect to the database
    # if not then we need to exit
    click.echo("Checking database connection")
    try:
        engine = create_engine(config.dburl.replace("+asyncpg", ""))
        click.echo(config.dburl)
        engine.connect()
        engine.dispose()
        click.echo("Database connection successful")
    except Exception:
        click.echo(f"Failed to connect to the database {config.dbname}")
        if config.dbname not in ["runestone", "runestone_dev", "runestone_test"]:
            click.echo(
                "Normally the database name should be runestone or runestone_dev"
            )
        click.echo(f"    You are trying to connect to host: {config.dbhost}")
        if os.environ.get("DOCKER_COMPOSE", False):
            if config.dbhost == "localhost":
                click.echo(
                    "you almost certainly don't want localhost as the host in docker"
                )
                click.echo(
                    "The most common host names in docker are db, pgbouncer, or host.docker.internal"
                )
            else:
                click.echo(
                    "The most common host names in docker are db, pgbouncer, or host.docker.internal"
                )
            click.echo("    Are you sure you have the right host name?")
        click.echo(f"    with user: {config.dbuser}")
        if config.dbuser != "runestone":
            click.echo("Normally the username should be runestone")
        if config.conf == "development":
            click.echo(f"    and password: {config.dbpass}")
            click.echo("Check your .env file for DEV_DBURL and DC_DEV_DBURL")
        else:
            click.echo("Check your .env file for DBURL and DC_DBURL")

        sys.exit(1)


async def _initdb(config):
    # Because click won't natively support making commands async we can use this simple method
    # to call async functions.
    # Since we successfully dropped the database we need to initialize it here.

    await init_models()
    await create_initial_courses_users()
    await create_group("instructor")
    await create_group("editor")
    await create_group("author")
    await term_models()  # dispose of the engine


#
#    initdb
#
@cli.command()
@click.option(
    "--list_tables", is_flag=True, help="List all of the defined tables when done"
)
@click.option(
    "--reset", is_flag=True, help="drop database and delete all migration information"
)
@click.option("--force", is_flag=True, help="answer Yes to confirm questions")
@pass_config
async def initdb(config, list_tables, reset, force):
    """Initialize and optionally reset the database"""
    checkEnvironment()
    if reset:
        if not force:
            click.confirm(
                "Resetting the database will delete the database and the contents of the databases folder.  Are you sure?",
                default=False,
                abort=True,
                prompt_suffix=": ",
                show_default=True,
                err=False,
            )

        conn = psycopg2.connect(
            database="template1",
            user=config.dbuser,
            password=config.dbpass,
            host=config.dbhost,
        )
        conn.set_session(autocommit=True)
        curs = conn.cursor()
        curs.execute(SQL("DROP DATABASE {}").format(Identifier(config.dbname)))
        curs.execute(
            SQL("CREATE DATABASE {} WITH OWNER = {}").format(
                Identifier(config.dbname), Identifier(config.dbuser)
            )
        )
        curs.close()
        conn.close()

        # Because click won't natively support making commands async we can use this simple method
        # to call async functions.
        # Since we successfully dropped the database we need to initialize it here.
        settings.drop_tables = "Yes"
        await _initdb(config)
        click.echo("Created new tables")

    click.echo(
        message="Initializing the database", file=None, nl=True, err=False, color=None
    )

    if not reset:
        await _initdb(config)


#
#    addcourse
#


@cli.command()
@click.option("--course-name", help="The name of a course to create")
@click.option("--basecourse", help="The name of the basecourse")
@click.option(
    "--start-date", default="2001-01-01", help="Start Date for the course in YYYY-MM-DD"
)
@click.option("--python3/--no-python3", default=True, help="Use python3 style syntax")
@click.option(
    "--login-required/--no-login-required",
    help="Only registered users can access this course?",
)
@click.option("--institution", help="Your institution")
@click.option("--courselevel", help="Your course level", default="unknown")
@click.option("--allowdownloads", help="enable download button", default="F")
@click.option("--language", default="python", help="Default Language for your course")
@click.option("--host", default="runestone.academy", help="runestone server host name")
@click.option(
    "--newserver/--no-newserver", default=True, help="use the new book server"
)
@click.option(
    "--allow_pairs/--no-allow-pairs",
    default=False,
    help="enable experimental pair programming support",
)
@pass_config
async def addcourse(
    config,
    course_name,
    basecourse,
    start_date,
    python3,
    login_required,
    institution,
    courselevel,
    allowdownloads,
    language,
    host,
    newserver,
    allow_pairs,
):
    """Create a course in the database"""

    if not basecourse:
        basecourse = await click.prompt("Base Course: ")
    bookrec = await fetch_library_book(basecourse)
    if not bookrec:
        click.echo(
            f"{basecourse} Not Found: Please add the book first using `addbookauthor"
        )
        exit(1)
    if bookrec and bookrec.build_system is None:
        click.echo(
            f"{basecourse} Not Found: Build the corresponding base course first!"
        )
        exit(1)
    done = False
    regex = r"^([\x30-\x39]|[\x41-\x5A]|[\x61-\x7A]|[_-])*$"
    if course_name:
        use_defaults = True
    else:
        use_defaults = False
    while not done:
        if not course_name:
            course_name = await click.prompt("Course Name")
        if not re.match(regex, course_name):
            click.echo("Course name must be alphanumeric or underscore")
            course_name = None
            continue
        if not python3 and not use_defaults:
            python3 = (
                "T" if click.confirm("Use Python3 style syntax?", default=True) else "F"
            )
        else:
            python3 = "T" if python3 else "F"
        if not basecourse and not use_defaults:
            basecourse = await click.prompt("Base Course")
        if not start_date and not use_defaults:
            start_date = await click.prompt("Start Date YYYY-MM-DD")
        if not institution and not use_defaults:
            institution = await click.prompt("Your institution")
        # TODO: these prompts make no sense -- only ask for them if the option was False??? Looks like a copy-and-paste error.
        if not login_required and not use_defaults:
            login_required = (
                "T" if click.confirm("Require users to log in", default=True) else "F"
            )
        else:
            login_required = "T" if login_required else "F"
        if not allow_pairs and not use_defaults:
            allow_pairs = (
                "T"
                if click.confirm("Enable pair programming support", default=False)
                else "F"
            )
        else:
            allow_pairs = "T" if allow_pairs else "F"

        res = await fetch_course(course_name)
        if not res:
            done = True
        else:
            click.confirm(
                f"Course {course_name} already exists continue with a different name?",
                default=True,
                abort=True,
            )

    newCourse = CoursesValidator(
        course_name=course_name,
        base_course=basecourse,
        python3=python3,
        term_start_date=start_date,
        login_required=login_required,
        institution=institution,
        courselevel=courselevel,
        downloads_enabled=allowdownloads,
        allow_pairs=allow_pairs,
        new_server="T",
    )
    newCourse = await create_course(newCourse)
    click.echo("Course added to DB successfully")
    bc = await fetch_course(basecourse)
    if bc.id != newCourse.id:
        await copy_course_attributes(bc.id, newCourse.id)


#
#    build
#


@cli.command()
@click.option("--clone", default=None, help="clone the given repo before building")
@click.option("--ptx", is_flag=True, help="Build a PreTeXt book")
@click.option(
    "--gen", is_flag=True, help="Build PreTeXt generated assets (a one time thing)"
)
@click.option("--manifest", default="runestone-manifest.xml", help="Manifest file")
@click.option("--target", default="runestone", help="Target for PreTeXt build")
@click.argument("course", nargs=1)
@pass_config
async def build(config, clone, ptx, gen, manifest, target, course):
    """
    rsmanage build [options] COURSE
    Build the book for an existing course
    """
    res = await fetch_course(course)
    if not res:
        click.echo(
            click.style(
                f"Error:  The course {course} must already exist in the database -- use rsmanage addcourse",
                fg="red",
            ),
        )
        exit(1)

    os.chdir(settings.book_path)
    if clone:
        if os.path.exists(course):
            click.echo("Book repo already cloned, skipping")
        else:
            # check to make sure repo name and course name match
            res = subprocess.call(f"git clone {clone}", shell=True)
            if res != 0:
                click.echo(
                    "Cloning the repository failed, please check the URL and try again"
                )
                exit(1)

    # proj_dir = os.path.basename(repo).replace(".git", "")
    click.echo(f"Switching to book dir {course}")
    os.chdir(course)
    # Imported lazily: pulls in sphinx/fastapi, which are slow to import.
    from rsptx.build_tools.core import _build_runestone_book, _build_ptx_book

    if ptx:
        res = _build_ptx_book(config, gen, manifest, course, target=target)

    else:
        res = _build_runestone_book(config, course)

    if res.get("completed", False):
        click.echo(res.get("status", "Build Succeeded"))
    else:
        click.echo(res.get("status", "Build Failed see log for details"))


#
#    adduser
#
@cli.command()
@click.option(
    "--fromfile",
    default=None,
    type=click.File(mode="r"),
    help="read a csv file of users of the form username, email, first_name, last_name, password, course",
)
@click.option("--username", help="Username, must be unique")
@click.option("--password", help="password - plaintext -- sorry")
@click.option("--first_name", help="Real first name")
@click.option("--last_name", help="Real last name")
@click.option("--email", help="email address for password resets")
@click.option("--course", help="course to register for")
@click.option(
    "--ignore_dupes",
    is_flag=True,
    help="ignore duplicate student errors and keep processing",
)
@pass_config
async def adduser(
    config,
    fromfile,
    username,
    password,
    first_name,
    last_name,
    email,
    course,
    ignore_dupes,
):
    """Add a user (or users from a csv file)"""

    if fromfile:
        # if fromfile then be sure to get the full path name NOW.
        # csv file should be username, email first_name, last_name, password, course
        # users from a csv cannot be instructors
        course = None
        for line in csv.reader(fromfile):
            if len(line) != 6:
                click.echo("Not enough data to create a user.  Lines must be")
                click.echo("username, email, first_name, last_name, password, course")
                exit(1)
            if "@" not in line[1]:
                click.echo("emails should have an @ in them in column 2")
                exit(1)
            if course is None:
                course = await fetch_course(line[5])
            newUser = AuthUserValidator(
                username=line[0],
                password=line[4],
                first_name=line[2],
                last_name=line[3],
                email=line[1],
                course_name=line[5],
                instructor=False,
                created_on=canonical_utcnow(),
                modified_on=canonical_utcnow(),
                registration_key="",
                registration_id="",
                reset_password_key="",
                course_id=course.id,
                active=True,
                donated=False,
                accept_tcp=True,
            )
            res = await create_user(newUser)
            if not res:
                click.echo(
                    f"Failed to create user {line[0]} -- check your data or use --verbose for more detail"
                )
                exit(1)
            else:
                exit(0)

    else:
        userinfo = {}
        userinfo["username"] = username or await click.prompt("Username")
        userinfo["password"] = password or await click.prompt(
            "Password", hide_input=True
        )
        userinfo["first_name"] = first_name or await click.prompt("First Name")
        userinfo["last_name"] = last_name or await click.prompt("Last Name")
        userinfo["email"] = email or await click.prompt("email address")
        userinfo["course_name"] = course or await click.prompt(
            "course name (blank for none)", default="boguscourse", show_default=False
        )
        course = await fetch_course(userinfo["course_name"])
        new_user = AuthUserValidator(
            **userinfo,
            created_on=canonical_utcnow(),
            modified_on=canonical_utcnow(),
            registration_key="",
            registration_id="",
            reset_password_key="",
            course_id=course.id,
            active=True,
            donated=False,
            accept_tcp=True,
        )
        res = await create_user(new_user)
        if not res:
            click.echo(
                f"Failed to create user {userinfo['username']} error {res} fix your data and try again. Use --verbose for more detail"
            )
            exit(1)
        else:
            if userinfo["course_name"] == "boguscourse":
                click.echo(
                    click.style(
                        "Warning:  You created a user that is not enrolled in a course. ",
                        fg="yellow",
                    )
                )
            click.echo("Success")


@cli.command()
@click.argument("username", required=False)
@click.option("--password", help="password - plaintext -- sorry")
@pass_config
async def resetpw(config, username, password):
    """Change USERNAME's password. Useful If they can't do it through the normal mechanism"""
    userinfo = {}
    username = username or await click.prompt("Username")
    userinfo["password"] = password or await click.prompt("Password", hide_input=True)

    res = await fetch_user(username)
    if not res:
        click.echo(f"ERROR - User: {userinfo['username']} does not exist.")
        exit(1)
    res = await update_user(res.id, userinfo)

    click.echo("Success")


@cli.command()
@click.argument("username", required=False)
@pass_config
async def rmuser(config, username):
    """Remove the user USERNAME from the system completely."""

    sid = username or await click.prompt("Username")
    await delete_user(sid)


@cli.command()
@click.option("--checkdb", is_flag=True, help="check state of db and databases folder")
@pass_config
def env(config, checkdb):
    """Print out your configured environment
    If --checkdb is used then env will exit with one of the following exit codes
        0: no database, no database folder
        1: no database but databases folder
        2: database exists but no databases folder
        3: both database and databases folder exist
    """
    dbinit = 0
    dbdir = 0
    if checkdb:
        count = check_db_for_useinfo(config)
        if count == 0:
            dbinit = 0
            print("Database not initialized")
        else:
            dbinit = 2
            print("Database is initialized")

        if os.path.exists(DBSDIR):
            dbdir = 1
            print("Database migration folder exists")
        else:
            dbdir = 0
            print("No Database Migration Folder")

    if not checkdb or config.verbose:
        echoEnviron(config)

    print(f"Exiting with result of {dbinit | dbdir}")

    sys.exit(dbinit | dbdir)


@cli.command()
@click.argument("username", required=False)
@click.argument("course", required=False)
@pass_config
async def addinstructor(config, username, course):
    """
    Add the existing user USERNAME as an instructor for COURSE
    """

    username = username or await click.prompt("Username")
    course = course or await click.prompt("Course name")

    res = await fetch_user(username)
    if res:
        userid = res.id
    else:
        print("Sorry, that user does not exist")
        sys.exit(-1)

    res = await fetch_course(course)
    if res:
        courseid = res.id
    else:
        print("Sorry, that course does not exist")
        sys.exit(-1)

    # if needed insert a row into auth_membership
    res = await fetch_group("instructor")
    if res:
        role = res.id
    else:
        print(
            "Sorry, your system does not have the instructor role setup -- this is bad"
        )
        sys.exit(-1)

    res = await fetch_membership(role, userid)
    if not res:
        await create_membership(role, userid)
        print(f"made {username} an instructor")
    else:
        print(f"{username} is already an instructor")

    # if needed insert a row into user_courses
    res = await fetch_courses_for_user(userid)
    needs_enrollment = True
    for row in res:
        if row.course_name == course:
            print(f"{username} is already enrolled in {course}")
            needs_enrollment = False
    if needs_enrollment:
        await create_user_course_entry(userid, courseid)
        print(f"enrolled {username} in {course}")

    # if needed insert a row into course_instructor
    res = await fetch_instructor_courses(userid, courseid)

    if not res:
        await create_instructor_course_entry(userid, courseid)
        print(f"made {username} an instructor for {course}")
    else:
        print(f"{username} is already an instructor for {course}")


@cli.command()
@click.argument("username", required=False)
@click.argument("basecourse", required=False)
@pass_config
async def addeditor(config, username, basecourse):
    """
    Add the existing user USERNAME as an editor for the base course BASECOURSE
    """

    username = username or await click.prompt("Username")
    basecourse = basecourse or await click.prompt("Base Course name")
    res = await fetch_user(username)
    if res:
        userid = res.id
    else:
        click.echo(click.style("Sorry, that user does not exist", fg="red"))
        sys.exit(-1)

    res = await fetch_course(basecourse)
    if not res:
        click.echo(click.style("Sorry, that base course does not exist", fg="red"))
        sys.exit(-1)

    # if needed insert a row into auth_membership
    res = await fetch_group("editor")
    if res:
        role = res.id
    else:
        click.echo(
            click.style(
                "Sorry, your system does not have the editor role setup -- this is bad",
                fg="red",
            ),
        )
        sys.exit(-1)

    if not await is_editor(userid):
        await create_membership(role, userid)
        click.echo(click.style(f"made {username} an editor", fg="green"))
    else:
        click.echo(click.style(f"{username} is already an editor", fg="red"))

    try:
        await create_editor_for_basecourse(userid, basecourse)
    except Exception as e:
        click.echo(
            click.style(
                f"could not add {username} as editor - They probably already are",
                fg="red",
            )
        )
        print(f"Error: {e}")
        sys.exit(-1)

    click.echo(click.style(f"made {username} an editor for {basecourse}", fg="green"))


@cli.command()
@click.argument("course_name", required=False)
@click.option(
    "--students",
    is_flag=True,
    help="Also list the first name, last name, username, and email of each student",
)
@pass_config
async def courseinfo(config, course_name, students):
    """
    List all information for the single course COURSE_NAME

    """

    if not course_name:
        course_name = await click.prompt("What course do you want info about?")

    course = await fetch_course(course_name)
    if not course:
        click.echo(f"Sorry, the course {course_name} does not exist")
        sys.exit(-1)
    cid = course.id
    start_date = course.term_start_date
    inst = course.institution
    bc = course.base_course

    student_list = await fetch_users_for_course(course_name)
    s_count = len(student_list)
    res = await fetch_course_instructors(course_name)

    print(f"Course Information for {course_name} -- ({cid})")
    print(inst)
    print(f"timezone: {course.timezone}  Login Required: {course.login_required}")
    print(
        f"Downloads Enabled: {course.downloads_enabled} Allow Pairs: {course.allow_pairs}"
    )
    print(f"Base course: {bc}")
    print(f"Start date: {start_date}")
    print(f"Number of students: {s_count}")
    print("Instructors:")
    for row in res:
        print(" ", row.first_name, row.last_name, row.username, row.email)

    if students:
        print("Students:")
        for row in sorted(
            student_list,
            key=lambda s: ((s.last_name or "").lower(), (s.first_name or "").lower()),
        ):
            print(" ", row.first_name, row.last_name, row.username, row.email)


@cli.command()
@click.argument("course_name", required=False)
@click.option(
    "--force",
    is_flag=True,
    help="Skip the confirmation prompt -- for scripted use only",
)
@pass_config
async def deletecourse(config, course_name, force):
    """
    Delete COURSE_NAME and all of the data associated with it.

    This is irreversible. Students enrolled in the course are not deleted; they
    are moved to the base course and marked inactive. Base courses cannot be
    deleted this way.
    """
    if not course_name:
        course_name = await click.prompt("What course do you want to delete?")

    course = await fetch_course(course_name)
    if not course:
        click.echo(f"Sorry, the course {course_name} does not exist")
        sys.exit(-1)

    if course.base_course == course.course_name:
        click.echo(
            f"{course_name} is a base course; "
            "use the library commands to manage base courses."
        )
        sys.exit(-1)

    stats = await fetch_course_enrollment_stats(course.id, course.course_name)
    assignments = await fetch_assignments(course.course_name, fetch_all=True)
    instructors = await fetch_course_instructors(course.course_name)

    click.echo(f"Course: {course.course_name} ({course.id})")
    click.echo(f"  Institution: {course.institution}")
    click.echo(f"  Base course: {course.base_course}")
    click.echo(f"  Start date: {course.term_start_date}")
    click.echo(
        f"  Students: {stats['enrolled']} enrolled, "
        f"{stats['with_activity']} with recorded activity"
    )
    click.echo(f"  Last activity: {stats['last_activity'] or 'never'}")
    click.echo(f"  Assignments: {len(assignments)}")
    click.echo(
        "  Instructors: "
        + (", ".join(i.username for i in instructors) if instructors else "none")
    )
    click.echo("")
    click.echo(
        "This will permanently delete the course, its assignments and grades, and "
        "all student work recorded in it. It cannot be undone."
    )

    if not force:
        confirm = await click.prompt(
            "Type the course name to confirm deletion (anything else aborts)",
            default="",
            show_default=False,
        )
        if confirm != course.course_name:
            click.echo("Aborted -- nothing was deleted.")
            sys.exit(1)

    try:
        deleted = await delete_course_completely(course.course_name)
    except RuntimeError as e:
        click.echo(f"Could not delete {course.course_name}: {e}")
        sys.exit(-1)

    if deleted:
        click.echo(f"Deleted {course.course_name}")
    else:
        click.echo(f"{course.course_name} no longer exists")
        sys.exit(-1)


@cli.command()
@click.argument("username", required=False)
@pass_config
async def studentinfo(config, username):
    """
    display PII and all courses enrolled for USERNAME
    """

    if not username:
        username = await click.prompt("Student Id: ")

    student = await fetch_user(username)
    if not student:
        click.echo(f"Sorry, the user {username} does not exist")
        sys.exit(-1)
    courses = await fetch_courses_for_user(student.id)

    print("id\tFirst\tLast\temail")
    print(f"{student.id}\t{student.first_name}\t{student.last_name}\t{student.email}")
    print("")
    print("         Course        cid")
    print("--------------------------")

    if courses:
        for row in courses:
            print(f"{row.course_name.rjust(15)} {str(row.id).rjust(10)}")


@cli.command()
@click.argument("username", required=False)
@pass_config
async def instructorinfo(config, username):
    """
    Display PII for the instructor USERNAME plus every course they teach and
    its enrollment stats.
    """

    if not username:
        username = await click.prompt("Instructor username")

    instructor = await fetch_user(username)
    if not instructor:
        click.echo(f"Sorry, the user {username} does not exist")
        sys.exit(-1)

    print(f"Instructor information for {instructor.username}")
    print(f"  id:         {instructor.id}")
    print(f"  name:       {instructor.first_name} {instructor.last_name}")
    print(f"  email:      {instructor.email}")
    print(f"  active:     {instructor.active}")
    print(f"  created on: {instructor.created_on}")
    print(f"  home course: {instructor.course_name} ({instructor.course_id})")
    print("")

    ci_rows = await fetch_instructor_courses(instructor.id)
    if not ci_rows:
        print(f"{instructor.username} is not an instructor for any course.")
        return

    courses = []
    for row in ci_rows:
        course = await fetch_course_by_id(row.course)
        if not course:
            # A course_instructor row whose course is gone -- worth seeing.
            print(f"WARNING: course id {row.course} no longer exists")
            continue
        stats = await fetch_course_enrollment_stats(course.id, course.course_name)
        courses.append((course, stats))

    courses.sort(key=lambda c: (c[0].term_start_date is None, c[0].term_start_date))

    name_width = max([len(c.course_name) for c, _ in courses] + [len("Course")])
    base_width = max([len(c.base_course) for c, _ in courses] + [len("Base course")])
    header = (
        f"{'Course'.ljust(name_width)}  {'cid'.rjust(6)}  "
        f"{'Base course'.ljust(base_width)}  {'Term start'.ljust(10)}  "
        f"{'Enrolled'.rjust(8)}  {'Active'.rjust(6)}  {'Worked'.rjust(6)}  "
        "Last activity"
    )
    print(f"Courses taught by {instructor.username} ({len(courses)}):")
    print(header)
    print("-" * len(header))

    total_enrolled = 0
    total_active = 0
    for course, stats in courses:
        last = stats["last_activity"]
        print(
            f"{course.course_name.ljust(name_width)}  {str(course.id).rjust(6)}  "
            f"{course.base_course.ljust(base_width)}  "
            f"{str(course.term_start_date).ljust(10)}  "
            f"{str(stats['enrolled']).rjust(8)}  {str(stats['active']).rjust(6)}  "
            f"{str(stats['with_activity']).rjust(6)}  "
            f"{last.strftime('%Y-%m-%d') if last else 'never'}"
        )
        total_enrolled += stats["enrolled"]
        total_active += stats["active"]

    print("")
    print(
        f"Total: {len(courses)} courses, {total_enrolled} enrollments, "
        f"{total_active} in active accounts"
    )
    print(
        "(Worked = distinct students with a recorded interaction in the course; it can "
        "exceed Enrolled when a student has since been unenrolled)"
    )


@cli.command()
@click.argument("course", required=False)
@click.argument("attr", required=False)
@click.argument("value", required=False)
@pass_config
async def addattribute(config, course, attr, value):
    """
    Add the attribute ATTR with VALUE to COURSE in the `course_attributes` table

    """
    course = course or await click.prompt("Name of the course ")
    attr = attr or await click.prompt("Attribute to set: ")
    value = value or await click.prompt(f"Value of {attr}: ")

    res = await fetch_course(course)
    if res:
        course_id = res.id
    else:
        print("Sorry, that course does not exist")
        sys.exit(-1)
    try:
        res = await create_course_attribute(course_id, attr, value)
    except UniqueViolation:
        click.echo(f"Can only have one attribute {attr} per course")
    except IntegrityError:
        click.echo(f"Can only have one attribute {attr} per course")

    click.echo("Success")


@cli.command()
@click.argument("course", required=False)
@pass_config
async def showattrs(config, course):
    """
    Show all attributes for a course

    """
    course = course or await click.prompt("Name of the course ")

    res = await fetch_course(course)
    if res:
        course_id = res.id
    else:
        print("Sorry, that course does not exist")
        sys.exit(-1)

    attr_dict = await fetch_all_course_attributes(course_id)
    for key in attr_dict:
        print(key, attr_dict[key])


@cli.command()
@click.argument("course", required=False)
@pass_config
async def instructors(config, course):
    """
    List instructor information for all courses, or just for COURSE

    """
    if course:
        print(f"Instructors for {course}")
        res = await fetch_course_instructors(course)

    else:
        res = await fetch_course_instructors()

    for row in res:
        print(row.id, row.username, row.first_name, row.last_name, row.email)


@cli.command()
@click.argument("domain", required=False)
@pass_config
async def approvedomain(config, domain):
    """
    Approve a domain for LTI 1.3
    """
    if domain:
        print(f"Domain approval for {domain}")
    else:
        domain = await click.prompt("Domain to approve")

    res = None
    try:
        res = await create_domain_approval(domain, DomainApprovals.lti1p3)
    except Exception as e:
        print(f"Error fetching domain approval: {e}")
        sys.exit(-1)

    if res:
        print(f"Domain {domain} approved for LTI 1.3")
    else:
        print(f"Domain {domain} already approved for LTI 1.3")


#
#    grade
#


@cli.command()
@click.argument("course", required=False)
@click.option("--enforce", is_flag=True, help="Enforce deadline when grading")
@click.option("--pset", help="Database ID of the Problem Set")
@pass_config
async def grade(config, course, pset, enforce):
    """Grade a problem set in COURSE; hack for long-running grading processes"""
    os.chdir(findProjectRoot())

    userinfo = {}
    userinfo["course"] = course if course else await click.prompt("Name of course")
    userinfo["pset"] = pset if pset else await click.prompt("Problem Set ID")
    userinfo["enforce_deadline"] = (
        enforce if enforce else click.confirm("Enforce deadline?", default=True)
    )
    os.environ["RSM_USERINFO"] = json.dumps(userinfo)

    subprocess.call(
        f"{sys.executable} web2py.py -S runestone -M -R applications/runestone/rsmanage/grade.py",
        shell=True,
    )


@cli.command()
@click.option(
    "--basecourse",
    help="The name of a course that should already exist in the DB",
    prompt=True,
)
@click.option("--sample_size", help="Number of courses to sample", default=0)
@click.option("--course_list", help="List of courses to sample", default=None)
@click.option(
    "--preserve_user_ids", is_flag=True, help="Preserve user ids in the datashop export"
)
@pass_config
async def datashop(config, basecourse, sample_size, course_list, preserve_user_ids):
    """Export the course data to the datashop format"""
    if not sample_size:
        sample_size = await click.prompt("Sample size", default=0)
    if not course_list and sample_size == 0:
        course_list = await click.prompt("Course list")
    if course_list:
        course_list = [c.strip() for c in course_list.split(",")]
    if course_list and len(course_list) == 1:
        course_list = course_list[0]

    dburl = config.dburl.replace("+asyncpg", "")
    # Imported lazily: pulls in pandas, which is slow to import.
    from rsptx.data_extract import Anonymizer

    print(f"Creating Anonymizer {dburl}")
    a = Anonymizer(
        basecourse,
        dburl,
        sample_size=sample_size,
        specific_course=course_list,
        preserve_user_ids=preserve_user_ids,
    )
    print("Choosing Courses")
    a.choose_courses()
    print(a.chosen_courses)
    print("Getting Users")
    a.get_users()
    print("Getting user activities")
    a.get_user_activities()
    print("sessionizing")
    a.sessionize_data()
    print("combining to datashop")
    a.create_datashop_data()
    a.write_datashop()


#
#    fixtotals
#


def _parse_date(ctx, param, value):
    """Click callback: accept an ISO ``YYYY-MM-DD`` date or None."""
    if value is None:
        return None
    try:
        return datetime.date.fromisoformat(value)
    except ValueError:
        raise click.BadParameter(f"{value!r} is not an ISO date (YYYY-MM-DD)")


@cli.command()
@click.option("--course", default=None, help="Fix a single course by name")
@click.option(
    "--since",
    default=None,
    callback=_parse_date,
    help="Only courses whose term start date is on or after this ISO date",
)
@click.option(
    "--until",
    default=None,
    callback=_parse_date,
    help="Only courses whose term start date is on or before this ISO date",
)
@click.option("--assignment", default=None, help="Limit to one assignment by name")
@click.option(
    "--create-missing",
    is_flag=True,
    help="Also create grades rows for students who have none (pushes a 0 to the LMS)",
)
@click.option(
    "--dry-run", is_flag=True, help="Report what would change without writing"
)
@click.option("--yes", is_flag=True, help="Do not ask for confirmation")
@pass_config
async def fixtotals(
    config, course, since, until, assignment, create_missing, dry_run, yes
):
    """Repair stale assignment totals in the grades table.

    Manually graded questions used to be written to question_grades without
    rolling up into grades.score, so any assignment graded by hand before that
    fix can show a stale total in the gradebook and in the LMS. This recomputes
    each student's total from their per-question grades.

    Totals an instructor pinned with "Set total" (manual_total) are left alone,
    assignment thresholds are applied, and corrected scores are pushed to any
    LTI 1.3 tool -- the same rules the grader itself follows.

    Only students who already have a grades row are repaired. A student with no
    row never had a total to go stale, and creating one at 0 would push a fresh
    zero into the LMS for someone who simply has not submitted; pass
    --create-missing if you do want those rows materialised.

    Scope it with --course, or with --since / --until on the course term start
    date so that years of archived courses are not swept up:

    \b
        rsmanage fixtotals --since 2026-01-01 --dry-run
        rsmanage fixtotals --since 2026-01-01
        rsmanage fixtotals --course my_course_2026
    """
    from rsptx.grading_helpers.regrade import recompute_totals_detail

    if course:
        # Naming a course is bound enough on its own, so the date window does not
        # also apply. Say so rather than appearing to honour a filter we ignore.
        if since is not None or until is not None:
            click.echo("--course names the course directly; ignoring --since/--until.")
            since = until = None
        one = await fetch_course(course)
        if not one:
            click.echo(f"Sorry, the course {course} does not exist")
            sys.exit(-1)
        courses = [one]
    else:
        if since is None and until is None:
            click.echo(
                "Refusing to sweep every course. Pass --course, or bound the run "
                "with --since / --until on the course term start date."
            )
            sys.exit(-1)
        courses = await fetch_courses_by_start_date(since=since, until=until)

    if not courses:
        click.echo("No courses matched.")
        return

    window = " ".join(
        filter(
            None, [f"since {since}" if since else "", f"until {until}" if until else ""]
        )
    )
    click.echo(
        f"{len(courses)} course(s) selected{(' (' + window + ')') if window else ''}."
    )
    if not dry_run and not yes:
        if not click.confirm("Rewrite stale totals for these courses?", default=False):
            click.echo("Aborted.")
            return

    courses_touched = 0
    assignments_scanned = 0
    students_scanned = 0
    total_changed = 0
    total_manual = 0
    total_no_row = 0
    # Every other counter here is a (student, assignment) tally, which is the
    # right unit for "totals corrected". For the missing-row report the useful
    # question is also *how many people* that touches, so track them separately
    # -- keyed by course, since usernames are only unique within one.
    no_row_students = set()
    skipped_no_assignments = 0
    skipped_no_students = 0

    for c in courses:
        assignments = await fetch_assignments(c.course_name, fetch_all=True)
        if assignment:
            assignments = [a for a in assignments if a.name == assignment]
        if not assignments:
            skipped_no_assignments += 1
            continue

        # Instructors sit on the roster too; their own totals are not student
        # grades, so leave them out the way the grader routes do.
        instructor_ids = {
            u.username for u in await fetch_course_instructors(c.course_name)
        }
        sids = [
            u.username
            for u in await fetch_users_for_course(c.course_name)
            if u.username not in instructor_ids
        ]
        if not sids:
            skipped_no_students += 1
            continue

        course_changed = 0
        for a in assignments:
            assignments_scanned += 1
            changes = await recompute_totals_detail(
                c,
                a,
                sids,
                dry_run=dry_run,
                only_existing=not create_missing,
                instructor_triggered=True,
            )
            students_scanned += len(changes)
            total_manual += sum(1 for ch in changes if ch.skipped_manual)
            total_no_row += sum(1 for ch in changes if ch.skipped_no_grade_row)
            no_row_students.update(
                (c.course_name, ch.sid) for ch in changes if ch.skipped_no_grade_row
            )
            moved = [ch for ch in changes if ch.changed]
            course_changed += len(moved)
            for ch in moved:
                old = "none" if ch.old_score is None else ch.old_score
                click.echo(
                    f"  {c.course_name} / {a.name} / {ch.sid}: {old} -> {ch.new_score}"
                )

        if course_changed:
            courses_touched += 1
            total_changed += course_changed

    verb = "would be corrected" if dry_run else "corrected"
    click.echo("")
    click.echo(
        f"{total_changed} total(s) {verb} across {courses_touched} course(s); "
        f"scanned {assignments_scanned} assignment(s), {students_scanned} student "
        f"total(s), left {total_manual} pinned manual total(s) alone."
    )
    if total_no_row:
        click.echo(
            f"Left {total_no_row} missing grades row(s) untouched, across "
            f"{len(no_row_students)} student(s); pass --create-missing to "
            f"materialise those at their computed total."
        )
    # Say what was passed over, so an empty-looking run is never mistaken for
    # "everything was already correct".
    if skipped_no_assignments or skipped_no_students:
        click.echo(
            f"Skipped {skipped_no_assignments} course(s) with no matching "
            f"assignments and {skipped_no_students} with no enrolled students."
        )
    if dry_run:
        click.echo("Dry run -- nothing was written. Re-run without --dry-run to apply.")


@cli.command()
@click.option("--basecourse", default=None, help="Limit to one book")
@click.option(
    "--dry-run", is_flag=True, help="Report what would change without writing"
)
@click.option("--yes", is_flag=True, help="Do not ask for confirmation")
@pass_config
def dedup_page_questions(config, basecourse, dry_run, yes):
    """Merge duplicate page questions left behind by subchapter title changes.

    Older builds inserted a new ``page`` question whenever a subchapter was
    retitled, leaving two rows with the same chapter/subchapter.  This keeps the
    newest row for each subchapter and moves assignment readings, tags,
    competencies and reading grades from the stale rows onto it before deleting
    them.  Everything runs in one transaction; --dry-run rolls it back.

    \b
        rsmanage dedup-page-questions --dry-run
        rsmanage dedup-page-questions --basecourse csawesome2
    """
    from rsptx.build_tools.core import merge_duplicate_page_questions

    if not dry_run and not yes:
        scope = basecourse or "ALL books"
        if not click.confirm(f"Merge duplicate page questions for {scope}?"):
            return
    engine = create_engine(config.dburl.replace("+asyncpg", ""))
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            report = merge_duplicate_page_questions(conn, basecourse)
        except Exception:
            trans.rollback()
            raise
        for g in report:
            click.echo(
                f"{g['base_course']} {g['chapter']}/{g['subchapter']}: "
                f"keep {g['keep_id']} {g['keep_name']!r}"
            )
            for d in g["dropped"]:
                click.echo(
                    f"    drop {d['id']} {d['name']!r}: "
                    f"{d['assignment_questions_moved']} assignment(s) moved, "
                    f"{d['assignment_questions_deduped']} duplicate(s) removed, "
                    f"{d['tags_moved']} tag(s), {d['competencies_moved']} "
                    f"competenc(ies), {d['grades_moved']} grade(s) moved"
                    + (
                        f", {d['grades_conflict']} grade(s) LEFT (student "
                        "already graded under the kept name)"
                        if d["grades_conflict"]
                        else ""
                    )
                )
        dropped = sum(len(g["dropped"]) for g in report)
        click.echo(f"{len(report)} subchapter(s), {dropped} duplicate row(s).")
        if dry_run:
            trans.rollback()
            click.echo("Dry run -- nothing was written. Re-run without --dry-run.")
        else:
            trans.commit()
    engine.dispose()


@cli.command()
@click.option("--basecourse", default=None, help="Limit to one book")
@click.option(
    "--dry-run", is_flag=True, help="Report what would change without writing"
)
@click.option("--yes", is_flag=True, help="Do not ask for confirmation")
@click.option("--verbose", is_flag=True, help="List every page, not just the unusual")
@pass_config
def rename_page_questions(config, basecourse, dry_run, yes, verbose):
    """Give PreTeXt reading pages globally unique names.

    Pages used to be named by title ("Introduction/Objectives"), which other
    books can share.  This renames them to document-id/section-id
    ("cppds2/introduction_objectives") and moves their reading grades to the new
    names.  Everything runs in one transaction; --dry-run rolls it back.  RST
    books are left alone.

    \b
        rsmanage rename-page-questions --dry-run
        rsmanage rename-page-questions --basecourse csawesome2
    """
    from rsptx.build_tools.core import rename_page_questions as rename_pages

    if not dry_run and not yes:
        scope = basecourse or "ALL PreTeXt books"
        if not click.confirm(f"Rename page questions for {scope}?"):
            return
    engine = create_engine(config.dburl.replace("+asyncpg", ""))
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            report = rename_pages(conn, basecourse)
        except Exception:
            trans.rollback()
            raise
        totals = {}
        for p in report:
            t = totals.setdefault(p["base_course"], Counter())
            conflicts = p["grades_conflict"] + sum(
                d["grades_conflict"] for d in p["merged"]
            )
            t["skipped" if p["error"] else "pages"] += 1
            t["merged"] += len(p["merged"])
            t["moved"] += p["grades_moved"] + sum(
                d["grades_moved"] for d in p["merged"]
            )
            t["left"] += conflicts
            unusual = p["error"] or p["merged"] or conflicts or p["other_book_courses"]
            if not (verbose or unusual):
                continue
            click.echo(f"{p['id']} {p['old_name']!r} -> {p['new_name']!r}")
            if p["error"]:
                click.echo(f"    NOT RENAMED: {p['error']}")
            for d in p["merged"]:
                click.echo(
                    f"    merged duplicate {d['id']} {d['name']!r}: "
                    f"{d['assignment_questions_moved']} assignment(s) moved, "
                    f"{d['grades_moved']} grade(s) moved"
                )
            if conflicts:
                click.echo(
                    f"    {conflicts} grade(s) LEFT (student already graded "
                    "under the new name)"
                )
            if p["other_book_courses"]:
                click.echo(
                    f"    assigned in {p['other_book_courses']} course(s) on another "
                    "book; their grades were NOT moved"
                )
        for book, t in totals.items():
            click.echo(
                f"{book}: {t['pages']} page(s) renamed, {t['merged']} duplicate(s) "
                f"merged, {t['moved']} grade(s) moved, {t['left']} grade(s) left, "
                f"{t['skipped']} page(s) skipped"
            )
        if not report:
            click.echo("Nothing to rename.")
        if dry_run:
            trans.rollback()
            click.echo("Dry run -- nothing was written. Re-run without --dry-run.")
        else:
            trans.commit()
    engine.dispose()


@cli.command()
@pass_config
def db(config):
    """
    Connect to the database based on the current configuration
    """
    sys.exit(
        subprocess.run(["pgcli", f"{config.dburl.replace('+asyncpg', '')}"]).returncode
    )


@cli.command()
@click.argument("course_name", required=False)
@click.argument("assignment_name", required=False)
@click.option("--sid", default=None)
@click.option("-t", "--timezone", default=0)
@pass_config
async def showanswers(config, course_name, assignment_name, sid, timezone):
    """
    Show students answers for a given assignment

    """
    course_name = course_name or await click.prompt("Name of the course ")

    course = await fetch_course(course_name)
    if course:
        click.echo(f"Course ID: {course.id}")
    else:
        click.echo("Sorry, that course does not exist")
        sys.exit(-1)

    assigns = await fetch_assignments(course.course_name)
    current_assignment = None
    for assign in assigns:
        if assign.name == assignment_name:
            current_assignment = assign
            break
    if current_assignment is None:
        click.echo("Sorry, that assignment does not exist")
        click.echo("Here are the available assignments:")
        for assign in assigns:
            click.echo(f"{assign.name}")
        sys.exit(-1)
    engine = create_engine(config.dburl.replace("+asyncpg", ""))
    conn = engine.connect()
    if sid:
        sid = f"and useinfo.sid = '{sid}'"
    else:
        sid = ""

    aqs = conn.execute(
        text(
            f"select question_id, reading_assignment from assignment_questions where assignment_id = {current_assignment.id}"
        )
    )
    has_readings = False
    qlist = []
    for q in aqs:
        if q.reading_assignment:
            has_readings = True
            qlist.append(q.question_id)

    res = conn.execute(text(f"""
    select useinfo.timestamp as ts,name,sid,event,act from assignment_questions
        join questions ON questions.id = assignment_questions.question_id
        join useinfo on questions.name = useinfo.div_id
        where assignment_id = {current_assignment.id} {sid if sid else ""}
        order by sid, useinfo.timestamp
                   """))
    click.echo(
        f"Assignment ({current_assignment.id}) Due: {current_assignment.duedate}"
    )

    dd = datetime.timedelta(hours=int(timezone))
    for row in res:
        if (row.ts + dd) > current_assignment.duedate:
            click.echo(
                click.style(
                    f"> {row.ts} {row.sid:<15} {row.name:<40} {row.event:<10} {row.act:<30}",
                    fg="red",
                )
            )
        else:
            click.echo(
                f"< {row.ts} {row.sid:<15} {row.name:<40} {row.event:<10} {row.act:<30}"
            )

    if has_readings:
        click.echo("\n\nReading Assignment Questions")
        qres = conn.execute(text(f"""
        select chapter, subchapter from questions where id in ({','.join([str(q) for q in qlist])})
        """))
        div_ids = []
        for row in qres:
            alist = conn.execute(text(f"""
                select name from questions where chapter = '{row.chapter}' and subchapter = '{row.subchapter}' and base_course = '{course.base_course}' and id not in ({','.join([str(q) for q in qlist])})
                """))
            for a in alist:
                div_ids.append(a.name)
        if div_ids:
            res = conn.execute(text(f"""
    select useinfo.timestamp as ts,div_id,sid,event,act
    from useinfo
    where div_id in ({','.join([f"'{d}'" for d in div_ids])}) {sid} and course_id = '{course.course_name}'
    order by sid, useinfo.timestamp
                """))
        for row in res:
            if (row.ts + dd) > current_assignment.duedate:
                click.echo(
                    click.style(
                        f"> {row.ts} {row.sid:<15} {row.div_id:<40} {row.event:<10} {row.act:<30}",
                        fg="red",
                    )
                )
            else:
                click.echo(
                    f"< {row.ts} {row.sid:<15} {row.div_id:<40} {row.event:<10} {row.act:<30}"
                )
    conn.close()


@cli.command()
@click.argument("assignment_id", type=int, required=False)
@pass_config
async def showassignment(config, assignment_id):
    """
    Show the questions in an assignment, in assignment order

    Give the numeric ASSIGNMENT_ID, or omit it to be prompted for the
    course name and assignment name.
    """
    if assignment_id is None:
        course_name = await click.prompt("Name of the course ")
        course = await fetch_course(course_name)
        if not course:
            click.echo("Sorry, that course does not exist")
            sys.exit(-1)
        assignment_name = await click.prompt("Name of the assignment ")
        assignment = await fetch_assignment_by_name(
            assignment_name, course.id, read_only=True
        )
        if assignment is None:
            click.echo("Sorry, that assignment does not exist")
            click.echo("Here are the available assignments:")
            for assign in await fetch_assignments(course.course_name):
                click.echo(f"{assign.name}")
            sys.exit(-1)
    else:
        try:
            assignment = await fetch_one_assignment(assignment_id, read_only=True)
        except HTTPException:
            click.echo(f"Sorry, assignment {assignment_id} does not exist")
            sys.exit(-1)

    click.echo(
        f"Assignment ({assignment.id}) {assignment.name}  Due: {assignment.duedate}  Points: {assignment.points}"
    )
    rows = (await fetch_assignment_questions(assignment.id)).all()
    if not rows:
        click.echo("This assignment has no questions")
        return
    click.echo(
        f"{'ID':>8}  {'Name':<40} {'Chapter':<20} {'Subchapter':<25} {'Type':<15} {'Points':>6}"
    )
    for row in rows:
        q = row.Question
        click.echo(
            f"{q.id:>8}  {q.name or '':<40} {q.chapter or '':<20} {q.subchapter or '':<25} {q.question_type or '':<15} {row.AssignmentQuestion.points:>6}"
        )


#
# Utility Functions Below here
#


def checkEnvironment():
    """
    Check the list of required and optional environment variables to be sure they are defined.
    """
    stop = False

    load_project_dotenv()

    if "SERVER_CONFIG" not in os.environ:
        click.echo("You must set your SERVER_CONFIG environment variable")
        sys.exit()

    config = os.environ["SERVER_CONFIG"]

    if config == "production":
        click.echo("Checking for required production environment variables")
        for var in REQ_ENV:
            if var not in os.environ:
                stop = True
                click.echo(
                    f"Missing required definition for {var} environment variable"
                )
    elif config == "test":
        if "TEST_DBURL" not in os.environ:
            stop = True
            click.echo("Missing definition for TEST_DBURL environment variable")
    elif config == "development":
        if "DEV_DBURL" not in os.environ:
            stop = True
            click.echo("Missing definition for DEV_DBURL environment variable")

    for var in OPT_ENV:
        if var not in os.environ:
            click.echo(f"You may want to define the {var} environment variable")

    if "DC_DBURL" in os.environ or "DC_DEV_DBURL" in os.environ:
        click.echo("You have defined docker compose specific environment variables")

    if stop:
        click.echo("You must define the required environment variables")
        sys.exit(1)


def echoEnviron(config):
    click.echo(f"RUNESTONE_PATH is {settings.runestone_path}")
    click.echo(f"BOOK_PATH is {settings.book_path}")
    click.echo(f"SERVER_CONFIG is {settings.server_config}")
    click.echo(f"The database URL is configured as {config.dburl}")
    click.echo(f"DBNAME is {config.dbname}")


def findProjectRoot():
    start = os.getcwd()
    prevdir = ""
    while start != prevdir:
        if os.path.exists(os.path.join(start, "web2py.py")):
            return start
        prevdir = start
        start = os.path.dirname(start)

    raise IOError("You must be in a web2py application to run rsmanage")


#
#    fill_practice_log_missings
#


def check_db_for_useinfo(config):
    eng = create_engine(config.dburl.replace("+asyncpg", ""))
    with eng.connect() as conn:
        res = conn.execute(
            text("select count(*) from pg_class where relname = 'useinfo'")
        )
        count = res.scalar()
    return count


@cli.command()
@click.argument("course", required=False)
def peergroups(course):
    """List the peer instruction partner groups recorded for COURSE"""
    r = redis.from_url(os.environ.get("REDIS_URI", "redis://redis:6379/0"))
    ap = r.hgetall(f"partnerdb_{course}")
    if len(ap) > 0:
        for x in ap.items():
            click.echo(x)
    else:
        click.echo(f"No Peer Groups found for {course}")


@cli.command()
@click.argument("book", required=False)
@click.argument("author", required=False)
@click.option("--github", help="url of book on github", default="")
@pass_config
async def addbookauthor(config, book, author, github):
    """Add AUTHOR with author permissions for BOOK to the Runestone DB.
    Note that this will create the permissions for the user designated as author
    to use the runestone author interface to build and deploy the book.
    The name of the book must match the document-id as defined in the docinfo section
    of the book's PreTeXt source.
    """
    book = book or await click.prompt("document-id or basecourse ")
    author = author or await click.prompt("Runestone username of an author or admin: ")

    a_row = await fetch_user(author)
    if not a_row:
        click.echo(f"Error - author {author} does not exist")
        sys.exit(-1)
    res = await fetch_course(book)  # verify this is a base course?
    if res:
        if res.base_course != book:
            click.echo(
                f"Error - {book} is not a base course, it is a course based on {res.base_course}"
            )
            sys.exit(-1)
        elif res.course_name == res.base_course:
            click.echo(f"Warning - {book} is already a base course")
        else:
            click.echo(f"Warning - Book {book} already exists in courses table")
    # Create an entry in courses (course_name, term_start_date, institution, base_course, login_required, allow_pairs, student_price, downloads_enabled, courselevel, newserver)
    if not res:
        new_course = CoursesValidator(
            course_name=book,
            base_course=book,
            python3=True,
            term_start_date=datetime.datetime.now(timezone.utc).date(),
            login_required=False,
            institution="Runestone",
            courselevel="",
            downloads_enabled=False,
            allow_pairs=False,
            new_server=True,
        )
        await create_course(new_course)
    # Try to deduce the github url from the working directory
    repo_path = None
    book_path = None
    if not github:
        lib_entry = await fetch_library_book(book)
        if lib_entry:
            github = lib_entry.github_url
            if not github:
                click.echo(f"Will now try to deduce the github url for {book}")
        if not github:
            # check to see if book exists under $BOOK_PATH
            github = find_github_url(book)
            if not github:
                book_path = await click.prompt(
                    f"Could not find a GitHub URL for {book}. Please provide the path to the repository on your local machine relative to $BOOK_PATH, or leave blank if it is not cloned locally",
                    default="",
                )
                github = find_github_url(book_path)
                if not github:
                    click.echo(
                        "Error: It appears you have not cloned a repo for this book. Exiting."
                    )
                    sys.exit(-1)
                # extract the final part of the path in book_path
                if book_path:
                    book_path = book_path.rstrip("/").split("/")[-1]
                    repo_path = f"/books/{book_path}"
    # create an entry in book_author (author, book)
    try:
        vals = dict(title=f"Temporary title for {book}", github_url=github)
        if repo_path:
            vals["repo_path"] = repo_path
        else:
            if not book_path:
                book_path = os.environ.get("BOOK_PATH", "/books/") + "/" + book
        proj_path = book_path or repo_path
        if os.path.exists(os.path.join(proj_path, "project.ptx")):
            vals["build_system"] = "PTX"
        else:
            vals["build_system"] = "Runestone"

        await create_library_book(book, vals)
    except Exception:
        click.echo(f"Warning: Book: {book} already exists in library")
        if lib_entry.github_url != github:
            vals = dict(github_url=github)
            if repo_path:
                vals["repo_path"] = repo_path
            await update_library_book(lib_entry.id, vals)

    try:
        await create_book_author(author, book)
    except Exception:
        click.echo(f"Warning: It appears that {author} is already an author of {book}")

    # create an entry in auth_membership (group_id, user_id)
    auth_row = await fetch_group("author")
    auth_group_id = auth_row.id

    if not await is_author(a_row.id):
        await create_membership(auth_group_id, a_row.id)


def find_github_url(book):
    book_path = os.path.join(settings.book_path, book)
    if os.path.exists(book_path):
        # try to find the .git directory
        git_path = os.path.join(book_path, ".git")
        if os.path.exists(git_path):
            # try to get the remote url from git
            res = subprocess.run(
                ["git", "-C", book_path, "config", "--get", "remote.origin.url"],
                capture_output=True,
                text=True,
            )
            if res.returncode == 0:
                return res.stdout.strip()
            else:
                click.echo("Could not determine github url from git config")
        else:
            click.echo(f"No .git directory found in {book_path}")
    else:
        click.echo(
            click.style(f"Warning: Book path {book_path} does not exist", fg="yellow")
        )
        return None
    return None


# command group for mangaging the library table


@cli.group()
@click.pass_context
def library(ctx):
    """subcommands for managing the library table"""
    pass


@library.command("visible")
@click.pass_context
@click.argument("book")
@click.option("--show/--hide", default=True, help="show the book in the library")
async def library_visible(ctx, book, show):
    """
    Show or hide the book on the library page
    """
    print(f"Setting the is_visible flag to {show} for {book} in the library")
    bookrec = await fetch_library_book(book)
    await update_library_book(bookrec.id, dict(is_visible=show))


@library.command("forclass")
@click.pass_context
@click.argument("book")
@click.option(
    "--show/--hide", default=True, help="show the book in the custom course page"
)
async def library_forclass(ctx, book, show):
    """
    Show or hide the book in the course creation page
    """
    print(f"Setting the for_classes flag to {show} for {book} in the library")
    bookrec = await fetch_library_book(book)
    await update_library_book(bookrec.id, dict(for_classes=show))


@library.command("show")
@click.pass_context
@click.argument("book")
async def library_show(ctx, book):
    """Show all data for this book in the library"""
    bookrec = await fetch_library_book(book)
    click.echo(f"Title: {bookrec.title}")
    click.echo(f"Authors: {bookrec.authors}")
    click.echo(f"shelf sections: {bookrec.shelf_section}")
    click.echo(f"description: {bookrec.description}")
    click.echo("-----------------")
    click.echo(f"for_classes: {bookrec.for_classes}")
    click.echo(f"is_visible: {bookrec.is_visible}")
    click.echo(f"repo_path: {bookrec.repo_path}")
    click.echo(f"github_url: {bookrec.github_url}")
    click.echo(f"prebuild_hook: {bookrec.prebuild_hook}")
    click.echo(f"postbuild_hook: {bookrec.postbuild_hook}")


@library.command("repo_path")
@click.pass_context
@click.argument("book")
@click.option("--path", default=None, help="Path to the book on your local machine")
async def library_repo_path(ctx, book, path):
    """
    Set the repo_path for the book in the library
    """
    if not path:
        path = await click.prompt(
            "Please provide the path to the book on your local machine relative to $BOOK_PATH"
        )
    print(f"Setting the repo_path to {path} for {book} in the library")
    if path.startswith("/"):
        click.echo(
            click.style(
                "Warning: The path should be relative to $BOOK_PATH, not an absolute path",
                fg="yellow",
            )
        )
        path = path.split("/")[-1]  # get the last part of the path
    path = f"/books/{path}"  # prepend /books/ to the path
    bookrec = await fetch_library_book(book)
    await update_library_book(bookrec.id, dict(repo_path=path))


# add a new library command to set the github_url for the book
@library.command("github")
@click.pass_context
@click.argument("book")
@click.option("--url", default=None, help="GitHub URL of the book repository")
async def library_github(ctx, book, url):
    """
    Set the github_url for the book in the library
    """
    if not url:
        url = await click.prompt("Please provide the GitHub URL of the book repository")
    print(f"Setting the github_url to {url} for {book} in the library")
    bookrec = await fetch_library_book(book)
    await update_library_book(bookrec.id, dict(github_url=url))


@library.command("prebuild")
@click.pass_context
@click.argument("book")
@click.option("--command", default=None, help="Command to run before building the book")
@click.option("--remove", is_flag=True, help="Remove the prebuild hook")
async def library_prebuild(ctx, book, command, remove):
    """
    Set (or remove) the prebuild hook command for the book. build_books runs
    this command in the book's source directory before the build starts.
    """
    if remove:
        command = None
    elif not command:
        command = await click.prompt("Please provide the command to run before a build")
    print(f"Setting the prebuild_hook to {command} for {book} in the library")
    bookrec = await fetch_library_book(book)
    await update_library_book(bookrec.id, dict(prebuild_hook=command))


@library.command("postbuild")
@click.pass_context
@click.argument("book")
@click.option("--command", default=None, help="Command to run after the book is built")
@click.option("--remove", is_flag=True, help="Remove the postbuild hook")
async def library_postbuild(ctx, book, command, remove):
    """
    Set (or remove) the postbuild hook command for the book. build_books runs
    this command in the book's source directory after a successful build.
    """
    if remove:
        command = None
    elif not command:
        command = await click.prompt("Please provide the command to run after a build")
    print(f"Setting the postbuild_hook to {command} for {book} in the library")
    bookrec = await fetch_library_book(book)
    await update_library_book(bookrec.id, dict(postbuild_hook=command))


def _book_folder(bookrec):
    """The book's source folder under BOOK_PATH, or None if it can't be resolved safely.

    repo_path is the path inside the containers (/books/<dir>), so only its last
    component is used.  Books without one live in BOOK_PATH/<basecourse>.
    """
    name = os.path.basename((bookrec.repo_path or "").rstrip("/")) or bookrec.basecourse
    root = os.path.realpath(settings.book_path)
    folder = os.path.realpath(os.path.join(root, name))
    # never delete BOOK_PATH itself or anything outside it
    if os.path.dirname(folder) != root:
        return None
    return folder


@library.command("retire")
@click.argument("books", nargs=-1)
@click.option(
    "--unused-since",
    type=click.DateTime(formats=["%Y-%m-%d"]),
    default=None,
    help="Retire every book with no custom course starting on or after this date",
)
@click.option(
    "--dry-run", is_flag=True, help="List the books without changing anything"
)
@click.pass_context
async def library_retire(ctx, books, unused_since, dry_run):
    """
    Take books out of service: hide them from the library and the course
    creation page, set removed_on, and delete their folder from $BOOK_PATH.
    A book that was never used for a custom course is hidden, but you are
    asked before its folder is deleted and removed_on is set.

    \b
        rsmanage library retire --unused-since 2024-08-01 --dry-run
        rsmanage library retire oldbook1 oldbook2
    """
    if not books and not unused_since:
        raise click.UsageError("Give one or more BOOKS or --unused-since")
    if books and unused_since:
        raise click.UsageError("Give BOOKS or --unused-since, not both")

    if unused_since:
        candidates = await fetch_unused_library_books(unused_since.date())
    else:
        # named books are checked against "unused since tomorrow", which
        # matches every book and still reports its usage
        tomorrow = datetime.date.today() + datetime.timedelta(days=1)
        usage = {r.basecourse: r for r in await fetch_unused_library_books(tomorrow)}
        candidates = []
        for book in books:
            if book not in usage:
                click.echo(
                    click.style(
                        f"{book}: not in the library, or already retired", fg="yellow"
                    )
                )
            else:
                candidates.append(usage[book])

    for row in candidates:
        bookrec = await fetch_library_book(row.basecourse)
        folder = _book_folder(bookrec)
        click.echo(
            f"{row.basecourse} ({row.title}): {row.custom_courses_ever} custom "
            f"course(s), last started {row.last_custom_course_start or 'never'}; "
            f"folder {folder or '(unresolved)'}"
        )
        if dry_run:
            continue

        await update_library_book(bookrec.id, dict(is_visible=False, for_classes=False))
        if row.custom_courses_ever == 0 and not click.confirm(
            f"  {row.basecourse} was never used for a custom course. "
            "Delete its folder and mark it removed?",
            default=False,
        ):
            click.echo("  hidden; folder and removed_on left alone")
            continue

        if folder is None:
            click.echo(
                click.style(
                    f"  could not resolve a folder under {settings.book_path}; "
                    "not deleting anything",
                    fg="yellow",
                )
            )
        elif os.path.isdir(folder):
            shutil.rmtree(folder)
            click.echo(f"  deleted {folder}")
        else:
            click.echo(f"  {folder} does not exist")
        await update_library_book(bookrec.id, dict(removed_on=datetime.date.today()))
        click.echo("  retired")

    if dry_run:
        click.echo(f"Dry run -- {len(candidates)} book(s), nothing was changed.")


@cli.command()
@click.option("--send", is_flag=True, help="Actually send the check-in now")
@pass_config
async def telemetry(config, send):
    """Preview (default) or send the anonymous usage check-in.

    By default this only prints the exact payload that would be sent so you can
    see precisely what leaves your server. Use --send to transmit it now.
    Telemetry is opt-out: set TELEMETRY_ENABLED=false to turn it off entirely.
    """
    await init_models()
    try:
        payload = await build_checkin_payload()
        click.echo("Anonymous usage check-in payload (no personal data, no IP):")
        click.echo(json.dumps(payload, indent=2, default=str))
        click.echo(f"\nTelemetry enabled: {settings.telemetry_enabled}")
        click.echo(f"Destination: {settings.telemetry_url}")

        if not send:
            click.echo("\nNothing sent. Re-run with --send to transmit.")
            return

        # Use the standard library for this one-shot POST so rsmanage doesn't
        # need an HTTP client dependency.
        import urllib.error
        import urllib.request

        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            settings.telemetry_url,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                status_code = resp.status
        except urllib.error.HTTPError as e:
            status_code = e.code

        if status_code < 400:
            await set_last_sent(canonical_utcnow())
            click.echo(f"\nSent. Server responded HTTP {status_code}.")
        else:
            click.echo(f"\nServer responded HTTP {status_code}; not recorded.")
    finally:
        await term_models()


@cli.command("backfill-interactions")
@click.option(
    "--since",
    default="2026-01-01",
    show_default=True,
    help="Only fold in useinfo rows logged on or after this date (UTC).",
)
@click.option(
    "--start-id",
    type=int,
    default=None,
    help="Resume from this useinfo id (printed after every batch).",
)
@click.option(
    "--end-id",
    type=int,
    default=None,
    help="Stop before this useinfo id. Default: max(id) when the command starts.",
)
@click.option(
    "--batch-size",
    type=int,
    default=1_000_000,
    show_default=True,
    help="useinfo ids per transaction.",
)
@pass_config
async def backfill_interactions(config, since, start_id, end_id, batch_size):
    """Fill user_interactions from historical useinfo rows.

    Run after the user_interactions migration and after the servers that write
    it are deployed: rows logged from then on are recorded live, so the
    default end (max id at start) is all the history there is to fold in.
    Each batch commits on its own, so the command can be stopped and resumed
    with --start-id.  Re-running a range is safe for first/last interaction
    times but inflates the interaction counts.
    """
    since_dt = datetime.datetime.fromisoformat(since)
    try:
        first, last = await fetch_backfill_bounds(since_dt)
        if first is None:
            click.echo(f"No useinfo rows since {since}; nothing to do.")
            return
        lo = start_id if start_id is not None else first
        stop = end_id if end_id is not None else last + 1
        click.echo(f"Backfilling useinfo ids {lo}..{stop - 1} since {since}")
        total = 0
        while lo < stop:
            hi = min(lo + batch_size, stop)
            started = datetime.datetime.now()
            rows = await backfill_user_interactions(lo, hi, since_dt)
            total += rows
            elapsed = (datetime.datetime.now() - started).total_seconds()
            click.echo(
                f"  ids {lo}..{hi - 1}: {rows} tracker rows in {elapsed:.1f}s"
                f"  (resume with --start-id {hi})"
            )
            lo = hi
        click.echo(f"Done: {total} tracker rows inserted or updated.")
    finally:
        await term_models()


@cli.command("backfill-question-json")
@click.option(
    "--basecourse",
    multiple=True,
    help="Only questions in this base course (may be repeated). Default: all.",
)
@click.option(
    "--type",
    "question_types",
    multiple=True,
    help="Only questions of this question_type (may be repeated). Default: all "
    "types with a converter.",
)
@click.option("--name", help="Only the question with this name.")
@click.option(
    "--dry-run", is_flag=True, help="Report what would be converted; write nothing."
)
@click.option(
    "--verbose", is_flag=True, help="List each question that cannot be converted."
)
@pass_config
def backfill_question_json(config, basecourse, question_types, name, dry_run, verbose):
    """Give questions with only an htmlsrc their question_json.

    Only rows with from_source = 'F' and no question_json are touched; their
    htmlsrc is converted with the converters manifest processing uses.  A
    conversion is stored only when it is lossless, because the assignment
    builder regenerates a question's HTML from its question_json.

    \b
        rsmanage backfill-question-json --dry-run --verbose
        rsmanage backfill-question-json --basecourse thinkcspy
        rsmanage backfill-question-json --type mchoice --type parsonsprob
        rsmanage backfill-question-json --basecourse thinkcspy --name ex_3_1
    """
    from collections import Counter

    from sqlalchemy import JSON, bindparam

    from rsptx.build_tools.question_json import CONVERTERS, convert_htmlsrc

    unknown = sorted(set(question_types) - set(CONVERTERS))
    if unknown:
        raise click.BadParameter(
            f"{', '.join(unknown)}; choose from {', '.join(sorted(CONVERTERS))}",
            param_hint="--type",
        )

    # A JSON column written with Python None holds the JSON value null rather
    # than SQL NULL; both mean the question has no question_json.
    query = (
        "select id, name, base_course, question_type, htmlsrc from questions "
        "where from_source = 'F' "
        "and (question_json is null or question_json::text = 'null') "
        "and htmlsrc is not null and question_type in :types"
    )
    params = {"types": list(question_types) or sorted(CONVERTERS)}
    if basecourse:
        query += " and base_course in :courses"
        params["courses"] = list(basecourse)
    if name:
        query += " and name = :name"
        params["name"] = name
    stmt = text(query + " order by base_course, id").bindparams(
        bindparam("types", expanding=True)
    )
    if basecourse:
        stmt = stmt.bindparams(bindparam("courses", expanding=True))

    engine = create_engine(config.dburl.replace("+asyncpg", ""))
    examined = Counter()
    converted = Counter()
    reasons = Counter()
    updates = []
    with engine.connect() as conn:
        for row in conn.execute(stmt, params):
            examined[row.question_type] += 1
            conversion = convert_htmlsrc(row.question_type, row.htmlsrc)
            if conversion is not None and conversion.lossless:
                converted[row.question_type] += 1
                updates.append({"id": row.id, "qjson": conversion.question_json})
                continue
            losses = conversion.losses if conversion else ["htmlsrc is empty"]
            for loss in losses:
                reasons[row.question_type, loss] += 1
            if verbose:
                click.echo(
                    f"  #{row.id} {row.name} ({row.base_course}, "
                    f"{row.question_type}): {'; '.join(losses)}"
                )

    click.echo(f"Questions with htmlsrc but no question_json: {sum(examined.values())}")
    for qtype in sorted(examined):
        click.echo(
            f"  {qtype:<16} {converted[qtype]:>6} of {examined[qtype]:>6} convertible"
        )
    if reasons:
        click.echo("Not convertible because of:")
        for (qtype, reason), count in reasons.most_common(30):
            click.echo(f"  {count:>6}  {qtype:<16} {reason[:90]}")

    if not updates:
        return
    if dry_run:
        click.echo(f"Dry run: {len(updates)} questions would get a question_json.")
        return
    update = text(
        "update questions set question_json = :qjson where id = :id"
    ).bindparams(bindparam("qjson", type_=JSON))
    with engine.begin() as conn:
        conn.execute(update, updates)
    click.echo(f"Wrote question_json for {len(updates)} questions.")


# command group for managing the questions (exercise) table


@cli.group()
@click.pass_context
def questions(ctx):
    """subcommands for managing retired exercises"""
    pass


@questions.command("listretired")
@click.pass_context
@click.option("--base-course", default=None, help="Limit to one base course")
async def questions_listretired(ctx, base_course):
    """
    List exercises editors have retired, newest retirement last.
    """
    retired = await fetch_retired_questions(canonical_utcnow(), base_course)
    if not retired:
        click.echo("No exercises are retired.")
        return

    for q in retired:
        click.echo(
            f"{q.retired_on:%Y-%m-%d}  {q.base_course:30} {q.name:40} "
            f"retired by {q.retired_by or 'unknown'}"
        )
    click.echo(f"\n{len(retired)} retired exercise(s).")


@questions.command("unretire")
@click.pass_context
@click.argument("name")
@click.argument("base_course")
async def questions_unretire(ctx, name, base_course):
    """
    Put retired exercise NAME in BASE_COURSE back into circulation.
    """
    count = await unretire_question_by_name(name, base_course)
    if count:
        click.echo(f"{name} is searchable again.")
    else:
        click.echo(f"No exercise named {name} in {base_course}.")
        sys.exit(-1)


if __name__ == "__main__":
    cli(_anyio_backend="asyncio")
