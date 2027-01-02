# ************************************************************
# |docname| -- Define validation for endpoint query parameters
# ************************************************************
# This file contains the models we use for post requests and for type checking throughout the application.
# These object models should be used wherever possible to ensure consistency

# Imports
# =======
# These are listed in the order prescribed by `PEP 8`_.
#
# Standard library
# ----------------
from datetime import datetime
from dateutil.parser import isoparse
from typing import Container, Optional, Type, Dict, Tuple, Any, Union, List

# Third-party imports
# -------------------
from pydantic import (
    field_validator,
    StringConstraints,
    ConfigDict,
    BaseModel,
    BaseConfig,
    create_model,
    Field,
    Json,
)
from humps import camelize  # type: ignore
from typing_extensions import Annotated, TypedDict

# Local application imports
# -------------------------
# None.
from rsptx.response_helpers.core import canonical_utcnow


# Schema generation
# =================
# Change the ``BaseModel.from_orm`` method to return ``None`` if the input was ``None``, instead of a class full of variables set to ``None``.
class BaseModelNone(BaseModel):
    @classmethod
    def from_orm(cls, obj):
        return None if obj is None else super().from_orm(obj)

    model_config = ConfigDict(from_attributes=True)


# This creates then returns a Pydantic schema from a SQLAlchemy Table or ORM class.
#
# This is copied from https://github.com/tiangolo/pydantic-sqlalchemy/blob/master/pydantic_sqlalchemy/main.py then lightly modified.
def sqlalchemy_to_pydantic(
    # The SQLAlchemy model -- either a Table object or a class derived from a declarative base.
    db_model: Type,
    *,
    # An optional Pydantic `model config <https://pydantic-docs.helpmanual.io/usage/model_config/>`_ class to embed in the resulting schema.
    config: Optional[Type[BaseConfig]] = None,
    # The base class from which the Pydantic model will inherit.
    base: Type[BaseModel] = BaseModelNone,
    # SQLAlchemy fields to exclude from the resulting schema, provided as a sequence of field names. Ignore the id field by default.
    exclude: Container[str] = tuple(),
) -> Type[BaseModel]:
    # If provided an ORM model, get the underlying Table object.
    db_model = getattr(db_model, "__table__", db_model)

    fields: Dict[str, Union[Tuple[Type, Any], Type[BaseConfig]]] = {}
    for column in db_model.columns:
        # Determine the name of this column.
        name = column.key
        if name in exclude:
            continue

        # Determine the Python type of the column.
        python_type = column.type.python_type
        if python_type is str and hasattr(column.type, "length"):
            python_type = Annotated[
                str, StringConstraints(max_length=column.type.length)
            ]

        # Determine if the column can be null, meaning it's optional from a Pydantic perspective. Make the id column optional, since it won't be present when inserting values to the database.
        if column.nullable or name == "id":
            python_type = Optional[python_type]

        # Determine the default value for the column. Allow the id column to be null.
        default = column.default
        if callable(default):
            default = column.default()
        if column.default is None and not column.nullable and name != "id":
            default = ...

        # Build the schema based on this info.
        fields[name] = (python_type, default)

    # See `create_model <https://pydantic-docs.helpmanual.io/usage/models/#dynamic-model-creation>`_.
    if config:
        fields["__config__"] = config
    pydantic_model = create_model(str(db_model.name), __base__=base, **fields)  # type: ignore
    return pydantic_model


# Schemas
# =======
class LogItemIncoming(BaseModelNone):
    """
    This class defines the schema for what we can expect to get from a logging event.
    Because we are using pydantic type verification happens automatically, if we want
    to add additional constraints we can do so.
    """

    event: str
    act: str
    div_id: str
    course_name: str
    sid: Optional[str] = None
    answer: Optional[str] = None
    correct: Optional[Union[bool, int]] = None
    percent: Optional[float] = None
    clientLoginStatus: Optional[bool] = None
    timezoneoffset: Optional[float] = None
    timestamp: Optional[datetime] = None
    chapter: Optional[str] = None
    subchapter: Optional[str] = None
    assignment_id: Optional[int] = None
    # used by parsons
    source: Optional[str] = None
    # used by dnd
    min_height: Optional[int] = None
    # used by unittest
    passed: Optional[int] = None
    failed: Optional[int] = None
    # used by timed exam
    incorrect: Optional[int] = None
    skipped: Optional[int] = None
    time_taken: Optional[int] = None
    selector_id: Optional[str] = None


class AssessmentRequest(BaseModelNone):
    course: str
    div_id: str
    event: str
    sid: Optional[str] = None
    # See `Field with dynamic default value <https://pydantic-docs.helpmanual.io/usage/models/#required-optional-fields>`_.
    deadline: datetime = Field(default_factory=canonical_utcnow)
    # TODO[pydantic]: The following keys were removed: `json_encoders`.
    # Check https://docs.pydantic.dev/dev-v2/migration/#changes-to-config for more information.
    model_config = ConfigDict(
        json_encoders={
            datetime: lambda v: v.isoformat(),
        }
    )

    @field_validator("deadline", mode="before")
    @classmethod
    def time_validate(cls, v):
        if v:
            return isoparse(v)
        return isoparse(datetime.isoformat(canonical_utcnow()))


class TimezoneRequest(BaseModelNone):
    timezoneoffset: float
    timezone: Optional[str] = "UTC"


class LogRunIncoming(BaseModelNone):
    div_id: str
    code: str
    errinfo: str
    to_save: bool
    course: str
    clientLoginStatus: bool
    timezoneoffset: float
    language: str
    prefix: Optional[str] = None
    suffix: Optional[str] = None
    partner: Optional[str] = None
    sid: Optional[str] = None
    editDist: Optional[int] = None
    changesPerSecond: Optional[float] = None
    # set on an assignment page, and for a question served by a selectquestion
    assignment_id: Optional[int] = None
    selector_id: Optional[str] = None


# Schemas for Completion Data
# ---------------------------
class LastPageDataIncoming(BaseModelNone):
    last_page_url: str  # = Field(None, alias="lastPageUrl") is the manual way
    course_id: str = Field(alias="course")
    completion_flag: int
    pageLoad: bool
    markingComplete: bool
    markingIncomplete: bool
    last_page_scroll_location: int
    is_ptx_book: bool
    model_config = ConfigDict(alias_generator=camelize)


class LastPageData(BaseModelNone):
    last_page_url: str
    course_name: str = Field(alias="course_id")
    completion_flag: int
    last_page_scroll_location: int
    last_page_chapter: str
    last_page_subchapter: str
    last_page_accessed_on: datetime
    user_id: int


class SelectQRequest(BaseModel):
    selector_id: str
    questions: Optional[str] = None
    proficiency: Optional[str] = None
    points: Optional[int] = None
    min_difficulty: Optional[float] = None
    max_difficulty: Optional[float] = None
    not_seen_ever: Optional[bool] = None
    autogradable: Optional[bool] = None
    primary: Optional[bool] = None
    AB: Optional[str] = None
    toggleOptions: Optional[str] = None
    timedWrapper: Optional[str] = None
    limitBaseCourse: Optional[str] = None


class PeerMessage(BaseModel):
    type: str
    sender: str
    message: str
    broadcast: bool


class AssignmentIncoming(BaseModel):
    name: str
    description: str
    points: int
    duedate: datetime
    kind: str
    time_limit: Optional[int] = None
    nofeedback: Optional[bool] = False
    nopause: Optional[bool] = False
    peer_async_visible: Optional[bool] = False
    is_timed: Optional[bool] = False
    is_peer: Optional[bool] = False
    enforce_due: Optional[bool] = False
    visible: Optional[bool] = False
    visible_on: Optional[datetime] = None
    hidden_on: Optional[datetime] = None
    blind_grading: Optional[bool] = False


class QuestionIncoming(BaseModel):
    id: Optional[int] = None
    name: str
    source: str
    question_type: str
    htmlsrc: str
    autograde: Optional[str] = None
    question_json: Json
    chapter: Optional[str] = None
    subchapter: Optional[str] = None
    author: Optional[str] = None
    tags: Optional[str] = None
    description: Optional[str] = None
    difficulty: Optional[float] = None
    topic: Optional[str] = None
    is_private: Optional[bool] = False


class AssignmentQuestionIncoming(BaseModel):
    assignment_id: int
    question_id: int
    points: int
    order: Optional[int] = None


class SearchSpecification(BaseModel):
    source_regex: Optional[str] = None
    question_type: Optional[str] = None
    author: Optional[str] = None
    tag_list: Optional[str] = None
    base_course: Optional[str] = None
    assignment_id: Optional[int] = None


class ExercisesSearchRequest(BaseModel):
    """Request model for searching exercises with pagination and filtering"""

    # Base course flag - when true, uses current course's base_course
    use_base_course: bool = True
    base_course: Optional[str] = None

    # Assignment ID to filter out already assigned exercises
    assignment_id: Optional[int] = None

    # Pagination
    page: int = 0
    limit: int = 20

    # Sorting
    sorting: Dict[str, Any] = Field(
        default_factory=lambda: {"field": "name", "order": 1}
    )

    # Filters - consolidated JSON object for all filter types
    # Supports array values for multi-selection and match modes with field_matchMode pattern
    # Example: { "question_type": ["mchoice", "activecode"], "question_type_matchMode": "equals" }
    filters: Dict[str, Any] = Field(default_factory=dict)


class AssignmentsSearchRequest(BaseModel):
    """Request model for browsing shareable assignments from other courses"""

    # When true the search is limited to the caller's own book; when false it
    # spans every book on the platform.
    use_base_course: bool = False
    base_course: Optional[str] = None

    # When true, only assignments from courses the caller instructs. Independent
    # of the book filter -- an instructor may teach several courses on different
    # books -- so the two narrow the results together.
    only_my_courses: bool = False

    # Pagination. ``limit`` is bounded on both ends: zero would make the page
    # count divide by zero, and an unbounded value invites a huge scan.
    page: int = Field(default=0, ge=0)
    limit: int = Field(default=20, ge=1, le=100)

    # Sorting
    sorting: Dict[str, Any] = Field(
        default_factory=lambda: {"field": "name", "order": 1}
    )

    # Filters keyed by column name. Each value is a dict of the shape
    # {"value": <term>, "matchMode": "contains"}; the key "global" searches
    # assignment name/description, course name and book title at once.
    # Recognized keys beyond the Assignment columns: course_name, institution,
    # base_course, book_title.
    filters: Dict[str, Any] = Field(default_factory=dict)


class ScoringSpecification(BaseModel):
    assigned: bool = False
    score: Optional[Union[int, float]] = None
    # Set when an answer recomputes the assignment grade.
    total_score: Optional[Union[int, float]] = None
    max_score: Optional[int] = None
    question_id: Optional[int] = None
    assignment_id: Optional[int] = None
    which_to_grade: Optional[str] = None
    how_to_score: Optional[str] = None
    username: Optional[str] = None
    comment: Optional[str] = None


class ReadingAssignmentSpec(BaseModel):
    activities_required: int
    question_id: int
    assignment_id: int
    points: int
    name: str


class UpdateAssignmentExercisesPayload(BaseModel):
    isReading: bool
    assignmentId: int
    idsToAdd: Optional[List[int]] = None
    idsToRemove: Optional[List[int]] = None


class AssignmentQuestionUpdateDict(TypedDict, total=False):
    # AssignmentQuestion fields
    id: int
    assignment_id: int
    question_id: int
    points: int
    timed: Optional[bool]
    autograde: str
    which_to_grade: str
    reading_assignment: Optional[bool]
    sorting_priority: int
    activities_required: Optional[int]
    async_mode: Optional[str]

    # Question fields
    name: Optional[str]
    source: Optional[str]
    question_type: Optional[str]
    htmlsrc: Optional[str]
    question_json: Optional[Json]
    chapter: Optional[str]
    subchapter: Optional[str]
    author: Optional[str]
    topic: Optional[str]
    feedback: Optional[str]
    difficulty: Optional[float]
    tags: Optional[str]
    is_private: Optional[bool]

    # Sent back by the client along with the rest of the row, and ignored: the
    # server checks the question's stored owner against the logged-in user.
    owner: Optional[str]


class CreateExercisesPayload(BaseModel):
    id: Optional[int] = None
    name: str
    source: str
    question_type: str
    htmlsrc: str
    autograde: Optional[str] = None
    question_json: Json
    chapter: Optional[str] = None
    subchapter: Optional[str] = None
    author: Optional[str] = None
    tags: Optional[str] = None
    description: Optional[str] = None
    difficulty: Optional[float] = None
    topic: Optional[str] = None
    points: Optional[int] = None
    is_private: Optional[bool] = None

    is_reading: bool
    assignment_id: int


class ValidateQuestionNameRequest(BaseModel):
    name: str


class CopyQuestionRequest(BaseModel):
    original_question_id: int
    new_name: str
    assignment_id: Optional[int] = None
    copy_to_assignment: bool = False
    htmlsrc: Optional[str] = None
