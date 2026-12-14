"""
features/projects/projects.py – group repos into projects, so each piece of
work gets its own view: frontend and backend, two clients, a side project.

A project is a public name (+ optional description) over one or more repos.
Every repo belongs to exactly one project:

  * repos you grouped yourself      → the projects in review.json "projects"
  * every other repo                → its own project, automatically
                                      (id "repo:<repo>", named on export)

review.json:
    "projects": [{"id": "p-7f3a", "name": "Payments API", "description": "…",
                  "repos": ["github:jane/payments-api"], "hidden": false}]
    "projectNotes": {"p-7f3a": {"2023-Q1": "Moved to the new gateway…"}}

The analysis (features/analysis/analyze.py) runs once for all your work and
once per project, using resolve_projects(). Each project has its own
settings and its own export (features/publish/publish.py). Seals are per repo,
so regrouping never changes a seal.

Hiding a project ("Leave out of the export") means it gets no export.
"""

import json

AUTO = "repo:"


def is_own(entry):
    """A review.json entry that is just one repo's automatic project, named or described ("repo:X" with [X])."""
    repos = entry.get("repos") or []
    return len(repos) == 1 and entry.get("id") == AUTO + repos[0]


def grouping_key(review):
    """
    A stable text form of the grouping, stored in analysis.json to tell when
    it's out of date. Naming a one-repo project doesn't change the grouping.
    """
    groups = sorted((p.get("id", ""), tuple(sorted(p.get("repos") or [])))
                    for p in (review.get("projects") or []) if not is_own(p))
    return json.dumps(groups)


def resolve_projects(repos, review):
    """
    repos: [{"repo", "first", …}] for every repo with commits.
    Returns [{"id", "name", "description", "hidden", "auto", "repos": [repo, …]}],
    ordered by each project's first commit. Each repo appears exactly once:
    the first user project listing it wins; the rest get their own project.
    Empty user projects (all their repos moved away) are dropped.
    """
    first = {r["repo"]: r["first"] for r in repos}
    taken, ids, out = set(), set(), []
    for p in review.get("projects") or []:
        mine = [r for r in (p.get("repos") or []) if r in first and r not in taken]
        pid = str(p.get("id") or "")
        if not mine or not pid or pid in ids:
            continue
        if pid.startswith(AUTO) and mine != [pid[len(AUTO):]]:
            continue   # a "repo:X" id must hold exactly X (the page keeps it so); anything else is stale
        taken.update(mine)
        ids.add(pid)
        out.append({"id": pid, "name": str(p.get("name") or "").strip(),
                    "description": str(p.get("description") or "").strip(), "hidden": bool(p.get("hidden")),
                    "auto": False, "repos": mine})
    for r in repos:
        if r["repo"] not in taken:
            out.append({"id": AUTO + r["repo"], "name": "", "description": "", "hidden": False,
                        "auto": True, "repos": [r["repo"]]})
    out.sort(key=lambda p: min(first[r] for r in p["repos"]))
    return out


def repo_label(full_name):
    """'github:jane/web-app' → 'jane/web-app' (local display only)."""
    return full_name.split(":", 1)[-1]


def display_name(project, index, export_repo_names):
    """
    The project's public name: what you typed, else a default.
    Default = the repo name(s) if you publish repo names, else "Project 1", "Project 2"…
    (index = position among published projects, from 0).
    """
    if project["name"]:
        return project["name"]
    if export_repo_names:
        return " + ".join(repo_label(r).split("/")[-1] for r in project["repos"])
    return "Project %d" % (index + 1)
