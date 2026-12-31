import { readFileSync } from 'node:fs'
import process from 'node:process'
import { isRecord } from '@internals/utils'

/**
 * Stable identity for the CI runner a build run registers or reuses.
 */
export type CiContext = {
  /**
   * Fed into the machine token, so the same merge or pull request reuses one runner.
   */
  id: string
  /**
   * Runner display name shown in Studio.
   */
  name: string
  /** The commit this run builds, so the next build can diff against it. */
  commit?: string | undefined
  /** The branch a pull request merges into, and the `id` runs on that branch register under. */
  base?: { branch: string; id: string } | undefined
  /** The repository the run builds, as `owner/name`. Read on GitHub Actions only. */
  repository?: string | undefined
  /** The pull request the run belongs to. Read on GitHub Actions only. */
  pullRequestNumber?: number | undefined
}

type GithubPullRequest = { number: number; head?: { sha?: string }; base?: { ref?: string } }

function readGithubPullRequest(eventPath: string | undefined): GithubPullRequest | undefined {
  if (!eventPath) {
    return undefined
  }

  try {
    const event: unknown = JSON.parse(readFileSync(eventPath, 'utf8'))
    const pullRequest = isRecord(event) ? event.pull_request : undefined
    if (!isRecord(pullRequest) || typeof pullRequest.number !== 'number' || !pullRequest.number) return undefined
    const sha = isRecord(pullRequest.head) && typeof pullRequest.head.sha === 'string' ? pullRequest.head.sha : undefined
    const ref = isRecord(pullRequest.base) && typeof pullRequest.base.ref === 'string' ? pullRequest.base.ref : undefined

    return { number: pullRequest.number, ...(sha !== undefined && { head: { sha } }), ...(ref !== undefined && { base: { ref } }) }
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

/**
 * Detects the CI provider from its environment variables and derives a stable identity from it.
 * The GitHub row reproduces `gh:<repositoryId>:<prNumber>`, the identity `kubb-labs/action` has
 * always registered runners under, so an existing repository keeps reusing its runner.
 */
export function detectCi(env: Record<string, string | undefined> = process.env): CiContext | null {
  if (env.GITHUB_ACTIONS) {
    const pullRequest = readGithubPullRequest(env.GITHUB_EVENT_PATH)
    const repositoryId = env.GITHUB_REPOSITORY_ID ?? env.GITHUB_REPOSITORY ?? ''
    const branch = env.GITHUB_REF?.startsWith('refs/heads/') ? env.GITHUB_REF.slice('refs/heads/'.length) : undefined
    // A branch run is scoped by its ref, which a pull request number never collides with.
    const scope = pullRequest?.number ?? (branch ? `refs/heads/${branch}` : env.GITHUB_RUN_ID) ?? ''
    const baseBranch = pullRequest?.base?.ref

    return {
      id: `gh:${repositoryId}:${scope}`,
      name: `${env.GITHUB_REPOSITORY ?? 'github'}#${pullRequest?.number ?? branch ?? scope}`,
      // The head commit, not the merge commit a pull request run checks out.
      commit: pullRequest?.head?.sha ?? env.GITHUB_SHA,
      base: baseBranch ? { branch: baseBranch, id: `gh:${repositoryId}:refs/heads/${baseBranch}` } : undefined,
      repository: env.GITHUB_REPOSITORY,
      pullRequestNumber: pullRequest?.number,
    }
  }

  if (env.GITLAB_CI) {
    const scope = env.CI_MERGE_REQUEST_IID ?? env.CI_COMMIT_REF_SLUG ?? ''
    const baseBranch = env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME

    return {
      id: `gl:${env.CI_PROJECT_ID ?? ''}:${scope}`,
      name: `${env.CI_PROJECT_PATH ?? 'gitlab'}#${scope}`,
      commit: env.CI_MERGE_REQUEST_SOURCE_BRANCH_SHA || env.CI_COMMIT_SHA,
      base: baseBranch ? { branch: baseBranch, id: `gl:${env.CI_PROJECT_ID ?? ''}:${gitlabRefSlug(baseBranch)}` } : undefined,
    }
  }

  if (env.BITBUCKET_BUILD_NUMBER) {
    const scope = env.BITBUCKET_PR_ID ?? env.BITBUCKET_BRANCH ?? ''

    return { id: `bb:${env.BITBUCKET_REPO_UUID ?? ''}:${scope}`, name: `${env.BITBUCKET_REPO_FULL_NAME ?? 'bitbucket'}#${scope}`, commit: env.BITBUCKET_COMMIT }
  }

  if (env.CIRCLECI) {
    // Owner-qualified: two projects with the same name under different CircleCI orgs must not
    // collide on one runner, since registering it purges the other project's live sessions.
    const owner = env.CIRCLE_PROJECT_USERNAME ?? ''
    const project = env.CIRCLE_PROJECT_REPONAME ?? 'circleci'
    const scope = env.CIRCLE_PR_NUMBER ?? env.CIRCLE_BRANCH ?? ''

    return { id: `circle:${owner}:${project}:${scope}`, name: `${owner ? `${owner}/` : ''}${project}#${scope}`, commit: env.CIRCLE_SHA1 }
  }

  return null
}
