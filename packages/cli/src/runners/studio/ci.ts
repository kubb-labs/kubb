import { readFileSync } from 'node:fs'
import process from 'node:process'

/**
 * Stable identity for the CI agent a snapshot run registers or reuses.
 */
export type CiContext = {
  /**
   * Fed into the machine token, so the same merge or pull request reuses one agent.
   */
  id: string
  /**
   * Agent display name shown in Studio.
   */
  name: string
  /** The commit this run builds, so the next snapshot can diff against it. */
  commit?: string
  /** The branch a pull request merges into, and the `id` runs on that branch register under. */
  base?: { branch: string; id: string }
  /** The repository the run builds, as `owner/name`. Read on GitHub Actions only. */
  repository?: string
  /** The pull request the run belongs to. Read on GitHub Actions only. */
  pullRequestNumber?: number
}

type GithubPullRequest = { number: number; head?: { sha?: string }; base?: { ref?: string } }

function readGithubPullRequest(eventPath: string | undefined): GithubPullRequest | undefined {
  if (!eventPath) {
    return undefined
  }

  try {
    const event = JSON.parse(readFileSync(eventPath, 'utf8')) as { pull_request?: GithubPullRequest }
    return event.pull_request?.number ? event.pull_request : undefined
  } catch {
    return undefined
  }
}

/** Reproduces GitLab's `CI_COMMIT_REF_SLUG` for a branch it gives no slug of, like a merge request's target. */
export function gitlabRefSlug(ref: string): string {
  return ref
    .toLowerCase()
    .replace(/[^a-z0-9]/gu, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, '')
}

type Env = Record<string, string | undefined>

type GithubRun = Pick<CiContext, 'commit' | 'base'> & { scope: string; label: string }

/** A pull request run: scoped by its number, on its head commit, compared against the branch it merges into. */
function githubPullRequestRun(pullRequest: GithubPullRequest, repositoryId: string): GithubRun {
  const baseBranch = pullRequest.base?.ref
  return {
    scope: String(pullRequest.number),
    label: String(pullRequest.number),
    // The head commit, not the merge commit a pull request run checks out.
    commit: pullRequest.head?.sha,
    base: baseBranch ? { branch: baseBranch, id: `gh:${repositoryId}:refs/heads/${baseBranch}` } : undefined,
  }
}

/** A branch run is scoped by its ref, which a pull request number never collides with; any other run by its run id. */
function githubBranchRun(env: Env): GithubRun | undefined {
  const branch = env.GITHUB_REF?.startsWith('refs/heads/') ? env.GITHUB_REF.slice('refs/heads/'.length) : undefined
  if (branch) return { scope: `refs/heads/${branch}`, label: branch }
  return env.GITHUB_RUN_ID ? { scope: env.GITHUB_RUN_ID, label: env.GITHUB_RUN_ID } : undefined
}

/** The identity of a GitHub Actions run, or `null` when the repository or the run's scope is unknown. */
function detectGithub(env: Env): CiContext | null {
  const repositoryId = env.GITHUB_REPOSITORY_ID || env.GITHUB_REPOSITORY
  if (!repositoryId) return null
  const pullRequest = readGithubPullRequest(env.GITHUB_EVENT_PATH)
  const run = pullRequest ? githubPullRequestRun(pullRequest, repositoryId) : githubBranchRun(env)
  if (!run) return null

  return {
    id: `gh:${repositoryId}:${run.scope}`,
    name: `${env.GITHUB_REPOSITORY ?? 'github'}#${run.label}`,
    commit: run.commit ?? env.GITHUB_SHA,
    base: run.base,
    repository: env.GITHUB_REPOSITORY,
    pullRequestNumber: pullRequest?.number,
  }
}

/** The identity of a GitLab CI pipeline, or `null` when the project or the pipeline's scope is unknown. */
function detectGitlab(env: Env): CiContext | null {
  const projectId = env.CI_PROJECT_ID
  const scope = env.CI_MERGE_REQUEST_IID || env.CI_COMMIT_REF_SLUG
  if (!projectId || !scope) return null
  const baseBranch = env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME

  return {
    id: `gl:${projectId}:${scope}`,
    name: `${env.CI_PROJECT_PATH ?? 'gitlab'}#${scope}`,
    commit: env.CI_MERGE_REQUEST_SOURCE_BRANCH_SHA || env.CI_COMMIT_SHA,
    base: baseBranch ? { branch: baseBranch, id: `gl:${projectId}:${gitlabRefSlug(baseBranch)}` } : undefined,
  }
}

/** The identity of a Bitbucket Pipelines build, or `null` when the repository or the build's scope is unknown. */
function detectBitbucket(env: Env): CiContext | null {
  const repositoryId = env.BITBUCKET_REPO_UUID
  const scope = env.BITBUCKET_PR_ID || env.BITBUCKET_BRANCH
  if (!repositoryId || !scope) return null

  return { id: `bb:${repositoryId}:${scope}`, name: `${env.BITBUCKET_REPO_FULL_NAME ?? 'bitbucket'}#${scope}`, commit: env.BITBUCKET_COMMIT }
}

/** The identity of a CircleCI job, or `null` when the project, its owner, or the job's scope is unknown. */
function detectCircle(env: Env): CiContext | null {
  // Owner-qualified: two projects with the same name under different CircleCI orgs must not
  // collide on one agent, since registering it purges the other project's live sessions.
  const owner = env.CIRCLE_PROJECT_USERNAME
  const project = env.CIRCLE_PROJECT_REPONAME
  const scope = env.CIRCLE_PR_NUMBER || env.CIRCLE_BRANCH
  if (!owner || !project || !scope) return null

  return { id: `circle:${owner}:${project}:${scope}`, name: `${owner}/${project}#${scope}`, commit: env.CIRCLE_SHA1 }
}

/**
 * Detects the CI provider from its environment variables and derives a stable identity from it.
 * The GitHub row reproduces `gh:<repositoryId>:<prNumber>`, the identity `kubb-labs/action` has
 * always registered agents under, so an existing repository keeps reusing its agent.
 * Returns `null` outside a known CI, and when the provider leaves out the repository or the run's
 * scope: an id such as `gh::` would be shared with other projects, and registering it purges their live sessions.
 */
export function detectCi(env: Record<string, string | undefined> = process.env): CiContext | null {
  if (env.GITHUB_ACTIONS) return detectGithub(env)
  if (env.GITLAB_CI) return detectGitlab(env)
  if (env.BITBUCKET_BUILD_NUMBER) return detectBitbucket(env)
  if (env.CIRCLECI) return detectCircle(env)
  return null
}
