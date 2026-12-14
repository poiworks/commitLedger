"""
stopwords.py – words that say nothing about WHAT you worked on.

Three lists:
  ENGLISH – the usual "the, and, for…"
  GIT     – commit boilerplate ("merge", "wip", "fix", "pull request"…)
  PATH    – folder/file names every project has ("src", "index", "utils"…)

Anything else can be hidden with one click on the review page, so these only
need to catch the obvious noise. Add your own words here if you like.
"""

ENGLISH = """
a about above after again against all also am an and any are as at be because been
before being below between both but by can cannot could did do does doing done down
during each etc even ever every few for from further get gets got had has have having he
her here hers him his how however if in into is it its itself just let like made make
makes many may me might more most much must my no nor not now of off on once one only
or other our ours out over own per same she should since so some still such than that
the their theirs them then there these they this those though through thus to too two
under until up upon us use used using very via was we well were what when where which
while who whom why will with within without would yet you your yours
"""

GIT = """
add added adding adds update updated updates updating change changed changes changing
fix fixed fixes fixing fixup remove removed removes removing delete deleted deleting
merge merged merging branch branches into develop development dev master main trunk
release releases hotfix bugfix feature features feat chore refactor refactored
refactoring cleanup clean cleaned style styles format formatted formatting lint linting
wip temp tmp test tests testing tested pull request requests commit commits committed
revert reverted reverting rebase rebased squash squashed cherry pick picked minor major
small typo typos comment comments review reviewed pr mr version bump bumped initial
work working done new old more less some minor misc various stuff thing things issue
issues ticket tickets task tasks story bug bugs code file files line lines added part
again correct correctly proper properly missing now also first second final
see cc fyi per improve improved improves improving improvement improvements handle
handled handles handling implement implemented implements implementing implementation
ensure ensures allow allows allowed make making set sets unset move moved moves rename
renamed renaming tweak tweaks tweaked adjust adjusted adjustments tidy tidied cleanup
okay try trying tried attempt support supports supported should able better issue
relates related relate relating closes closed close resolves resolved resolve refs ref reference
co authored signed off reviewed
"""

PATH = """
src source lib libs app apps index main test tests spec specs mock mocks fixture
fixtures component components util utils utility utilities helper helpers common shared
core base asset assets public static dist build out bin config configs conf
package json yaml yml xml lock readme license changelog docs doc md txt html css scss
less svg png jpg jpeg gif ico woff woff2 ttf eot map min js jsx ts tsx mjs cjs vue py
java kt go rb php cs cpp h sql sh bat gradle pom node modules vendor third party www
web module modules pkg internal cmd api types type typings interface interfaces model
models view views controller controllers service services impl default defaults
constants constant enum enums dto dtos entity entities repository repositories
resource resources layout layouts page pages screen screens style styles theme themes
img image images icon icons font fonts hook hooks store stores reducer reducers action actions saga sagas selector selectors
migration migrations script scripts tool tools setup init env local prod production
staging github gitlab bitbucket pipelines docker dockerfile makefile jenkinsfile
button checkbox alert input
"""


def _to_set(*lists):
    return {w.strip().lower() for text in lists for w in text.split() if w.strip()}


# Noise in commit messages.
MESSAGE_STOPWORDS = _to_set(ENGLISH, GIT)

# Noise in file paths (includes the message list too).
PATH_STOPWORDS = _to_set(ENGLISH, GIT, PATH)
