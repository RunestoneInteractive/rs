Developing the Javascript for Runestone Components
--------------------------------------------------

The following is what you need to do to work on the javascript for a component testing it against a local build of a book written in PreTeXt.

1. Make a branch in your clone of ``https://github.com/RunestoneInteractive/rs``

2. Work on the javascript for the component in ``bases/rsptx/interactives/runestone/...``

3. From ``bases/rsptx/interactives`` run ``npm install`` and then ``npm run build -- --env builddir=PATH_TO_BOOK_OUTPUT/_static`` where ``PATH_TO_BOOK`` is a relative or absolute path to the book build folder (and, yes, the double ``--`` are necessary - one set for npm and the other for webpack).

   This should result in the Runestone assets being built in development mode (uncompressed) to ``_static/`` in the book build folder. If you do not set ``--env builddir``, the files will be built to ```bases/rsptx/interactives/runestone/dist``.

   To have webpack monitor for changes, and rebuild the Runestone assets on file change, use ``npm run watch -- --env builddir=PATH_TO_BOOK_OUTPUT/_static``

4. Set a ``stringparams`` in the PreteXt book for ``debug.rs.dev`` to ``true``. This will cause the book to load the development version of the Runestone assets. Without this flag, PreTeXt will look to download production assets from the Runestone CDN.  Note that it is not enough to just copy the new files to ``_static``; the PreTeXt must be built with the flag set for the pages to know what to load.
   
   If using the PreTeXt CLI, version 2.0 or greater, you can add a string param to a build target in your project file (i.e. as a child of the appropriate ``project/targets/target``) by adding the following: ``<stringparams debug.rs.dev="yes"/>``.  
   
   If you don't already have a stringparams element, you might have to change the target from a self-closing tag to an element that can have a child.  Change ``<target name="web" format="html"/>`` to ``<target name="web" format="html"><stringparams debug.rs.dev="yes"/></target>``.

5. Run ``pretext build`` in the root folder of the book

6. Run ``pretext view``

If you change your PreTeXt source, you just need to rerun 5 & 6. If you change your Runestone components code, rerun 3 (or use ``watch``) and then hard refresh your browser (Ctrl-F5).

If you are still working with old RST-based books, you can simply use the ``runestone build`` command which automatically copies the files to the correct location.

Unit tests
~~~~~~~~~~

The components have a `vitest <https://vitest.dev>`_-based unit test suite
that runs in a jsdom environment — no book build, server, or browser needed.
Tests live next to each component in
``runestone/<component>/test/*.test.js``.

Running the tests
.................

From ``bases/rsptx/interactives``::

    npm install        # first time only
    npm test           # run the whole suite once
    npm run test:watch # re-run on file change while developing

To run a single file or filter by test name::

    npx vitest run runestone/activecode/test/activecode.test.js
    npx vitest run -t "history scrubber"

How the harness works
.....................

The pieces, all under ``bases/rsptx/interactives``:

*   ``vitest.config.js`` — configures the jsdom environment and aliases
    ``common/js/renderComponent.js`` to a stub (the real module imports
    ``webpack.index.js`` and with it every component in the repo).
*   ``test-support/setup.js`` — runs before every test file.  It defines a
    minimal logged-out ``eBookConfig``, polyfills ``localStorage``, patches
    jsdom's ``Range`` for CodeMirror, and imports ``bookfuncs.js`` first to
    break the ``bookfuncs``/``runestonebase`` circular import.
*   ``test-support/jquery-globals.js`` — provides the page globals ``$`` and
    ``jQuery`` (plus tiny jQuery UI slider/resizable stubs).  On a real book
    page these come from Sphinx/PreTeXt; in tests, a component that still
    uses jQuery must import this shim explicitly at the top of its test file.
    **Do not import it in tests for a component that has been migrated off
    jQuery** — a passing suite without the shim is the proof that the
    component no longer depends on it.

Writing tests
.............

Tests build a DOM fixture the same way a book page does and construct the
component directly, for example::

    document.body.innerHTML = `
      <div class="runestone">
        <div data-component="activecode" id="test_ac_1" class="ac_section">
          <textarea data-lang="python">print('hello')</textarea>
        </div>
      </div>`;
    let ac = new ActiveCode({
        orig: document.getElementById("test_ac_1"),
        useRunestoneServices: false,
    });

Skulpt really runs Python inside jsdom, so tests can click Run (or call
``runProg()``) and assert on the output.  Note that stdout writes are
appended from short timeouts, so ``await`` a ~50ms delay after ``runProg()``
before asserting on the output element.

If you add a feature or a new component, please include tests that verify it
works.  ``runestone/activecode/test/`` is a good model to copy.

The ActiveCode editor
~~~~~~~~~~~~~~~~~~~~~

ActiveCode's editor is `CodeMirror 6 <https://codemirror.net/>`_. The code
that knows about CodeMirror lives in four modules in
``runestone/activecode/js/``; keep CodeMirror imports there rather than in the
ActiveCode classes.

*   ``ac_editor.js`` — ``ACEditor``, which owns the CodeMirror
    ``EditorView``.  The grader preview, LiveCode and book authors' own
    scripts reach ``window.componentMap[id].editor``, so ``ACEditor`` keeps
    the CodeMirror 5 names they use: ``getValue``, ``setValue``,
    ``refresh``, ``getWrapperElement``, ``on("change", handler)`` (the
    only CodeMirror 5 event) and the ``acEditEvent`` flag.  ``setValue`` is
    not reported as a student edit, but does call ``change`` handlers.
*   ``ac_languages.js`` — the CodeMirror language for each ``data-lang``
    value.  See :doc:`new_language`.
*   ``ac_regions.js`` — the read-only visible prefix (``^^^!``) and suffix
    (``===!``), and the lines named by ``data-highlight-lines``.  Screen
    readers can't see the fills or lock icons, so the editing area's
    ``aria-describedby`` lists the locked and highlighted lines.  Moving the
    cursor to another line announces "Locked" or "Highlighted" (or both)
    after the screen reader reads a line that is, and "Editable" on
    leaving the locked lines.  An edit refused by a lock is announced too
    (at most every two seconds).
*   ``ac_theme.js`` — the light and dark themes.

RST books get their JavaScript from the ``legacy_support`` branch, which
still uses CodeMirror 5.

Themes
......

Unlike the rest of the components, the editor's colors are not CSS
variables in ``variables.less``.  They are ordinary CodeMirror themes, so
that other CodeMirror themes can be offered later.  ``registerTheme(name,
{light, dark})`` in ``ac_theme.js`` registers a pair; each half is an
``EditorView.theme(..., {dark})`` plus its ``syntaxHighlighting`` style.

An editor shows the half that matches the page and switches when the page
does.  The page is dark when ``<html>`` has PreTeXt's ``dark-mode`` class or
Runestone's ``data-theme="dark"``.  The editor never reads
``prefers-color-scheme``: PreTeXt has already folded it into the class.

The default theme is ``vscode``, VS Code's Light+ and Dark+ colors from the
``@uiw/codemirror-theme-vscode`` package, without the package's font.  The
colors are copied into ``runestone/codehighlight/js/colors.js``, which the
code highlighter shares (see `Code outside the editor`_), and
``colors.test.js`` checks the copy against the package.  The few colors that
fell below WCAG AA contrast (4.5:1) on the background, a line fill or the
backgrounds PreTeXt gives code are adjusted there, and ``ac_theme.test.js``
checks every color.  ``runestone``, the colors
ActiveCode had under CodeMirror 5, is also registered.  ``ACEditor``'s
``theme`` option picks a theme by name, but nothing lets readers or courses
choose one yet.  Font and size are in
``editorLayout``, shared by every theme, and the fills for locked and
highlighted lines are in ``colors.js`` with a light and a dark value.

Code outside the editor
.......................

Program listings, inline code and the code in other components are colored
by ``runestone/codehighlight/js/``, with the editor's grammars and colors but
without the editor, which would add about 80 KB (compressed) to every page
with code.  Code opts in with ``data-syntax-highlight-language`` on its
``<code>`` element; on a ``<pre>`` around it, ``data-line-numbers`` and
``data-highlight-lines`` number and highlight lines as in an ActiveCode.

*   ``highlight_code_under.js`` — ``highlightCodeUnder(element)``, which
    components call on their container once they have built it.  It is
    tiny and loads the highlighter only when there is marked code.  The
    page bundle calls it for the whole page and exports it as
    ``runestoneComponents.highlightCodeUnder`` for code added later, such
    as in a knowl.  It also runs Prism, if a book built before PreTeXt
    marked code this way loads it.
*   ``codehighlight.js`` — the highlighter.  Each token gets a class for the
    light colors and one for the dark, and an injected style sheet picks
    between them by the page's mode, so switching modes redraws nothing.
    In dark mode code gets the editor's dark background.
*   ``languages.js`` — the languages, each loaded only when a page uses it:
    a Lezer grammar (``@lezer/*``, the grammars inside the
    ``@codemirror/lang-*`` packages) or a CodeMirror 5 style stream parser,
    which ``run_mode.js`` runs as ``StreamLanguage`` would.
*   ``colors.js`` — the colors, shared with the editor.

Nothing in ``codehighlight/js/`` may import the editor: no
``@codemirror/view``, ``state``, ``language``, ``lang-*`` and the like, and
no ``@uiw/*`` package.  ``editor_free.test.js`` follows every import and
fails if one does.  ``run_mode.test.js`` and ``languages.test.js`` check
that each language is tagged exactly as in the editor.

Pages without Runestone, such as PreTeXt slideshows, load
``prefix-code-highlight.js`` from the build instead: the highlighter alone,
with its own language chunks.  See ``codehighlight/js/standalone.js``.

Autocomplete
............

Instructors choose how much completion the editor offers with the
*ActiveCode Autocomplete* setting on the Course Settings page.  It is stored
as the ``ac_autocomplete`` course attribute and reaches the page as
``eBookConfig.course_attrs.ac_autocomplete``:

*   ``off`` — no completion.
*   ``on_request`` — Ctrl-Space completes words already in the code.  This
    is the default, and what a page with no Runestone server behind it gets.
*   ``as_you_type`` — suggestions pop up while typing: the language's own
    where its CodeMirror package has them, otherwise words in the code plus
    a keyword list from ``ac_languages.js``.

Timed exams never go beyond ``on_request``.
