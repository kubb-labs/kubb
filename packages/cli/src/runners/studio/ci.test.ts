import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectCi, gitlabRefSlug } from './ci.ts'

const tempFiles: Array<string> = []

function writeGithubEvent(payload: unknown): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'kubb-studio-ci-'))
  const file = path.join(dir, 'event.json')
  writeFileSync(file, JSON.stringify(payload))
  tempFiles.push(dir)
  return file
}

afterEach(() => {
  for (const dir of tempFiles.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('detectCi', () => {
  it('reads the head commit and the base branch of a GitHub pull request, and the base matches a run on that branch', () => {
    const eventPath = writeGithubEvent({ pull_request: { number: 42, head: { sha: 'head1234' }, base: { ref: 'main' } } })
    const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY_ID: '123456', GITHUB_REPOSITORY: 'acme/api', GITHUB_SHA: 'merge5678' }

    const pullRequest = detectCi({ ...env, GITHUB_EVENT_PATH: eventPath })
    const branch = detectCi({ ...env, GITHUB_REF: 'refs/heads/main' })

    expect(pullRequest).toEqual({
      id: 'gh:123456:42',
      name: 'acme/api#42',
      commit: 'head1234',
      base: { branch: 'main', id: 'gh:123456:refs/heads/main' },
      repository: 'acme/api',
      pullRequestNumber: 42,
    })
    expect(branch).toEqual({ id: 'gh:123456:refs/heads/main', name: 'acme/api#main', commit: 'merge5678', repository: 'acme/api' })
  })

  it.each([
    {
      ci: 'GitHub Actions',
      fallback: 'the run id',
      env: { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY_ID: '123456', GITHUB_REPOSITORY: 'acme/api', GITHUB_RUN_ID: '987' },
      expected: { id: 'gh:123456:987', name: 'acme/api#987', repository: 'acme/api' },
    },
    {
      ci: 'GitLab CI',
      fallback: 'the branch slug',
      env: { GITLAB_CI: 'true', CI_PROJECT_ID: '77', CI_PROJECT_PATH: 'acme/api', CI_COMMIT_REF_SLUG: 'main' },
      expected: { id: 'gl:77:main', name: 'acme/api#main' },
    },
  ])('falls back to $fallback when $ci has no pull request', ({ env, expected }) => {
    expect(detectCi(env)).toEqual(expected)
  })

  it('reads the target branch of a GitLab merge request, and the base matches a pipeline on that branch', () => {
    const env = { GITLAB_CI: 'true', CI_PROJECT_ID: '77', CI_PROJECT_PATH: 'acme/api', CI_COMMIT_SHA: 'a1b2c3d' }

    const mergeRequest = detectCi({ ...env, CI_MERGE_REQUEST_IID: '9', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'release/2.x' })
    const branch = detectCi({ ...env, CI_COMMIT_REF_SLUG: 'release-2-x' })

    expect(mergeRequest?.base).toEqual({ branch: 'release/2.x', id: 'gl:77:release-2-x' })
    expect(mergeRequest?.base?.id).toBe(branch?.id)
    expect(mergeRequest?.commit).toBe('a1b2c3d')
  })

  it('derives an id from Bitbucket Pipelines, and null outside a known CI', () => {
    expect(
      detectCi({
        BITBUCKET_BUILD_NUMBER: '5',
        BITBUCKET_REPO_UUID: '{repo-uuid}',
        BITBUCKET_REPO_FULL_NAME: 'acme/api',
        BITBUCKET_PR_ID: '3',
        BITBUCKET_COMMIT: 'a1b2c3d',
      }),
    ).toEqual({ id: 'bb:{repo-uuid}:3', name: 'acme/api#3', commit: 'a1b2c3d' })
    expect(detectCi({})).toBeNull()
  })

  it.each([
    { ci: 'GitHub Actions', missing: 'the repository', env: { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '987' } },
    { ci: 'GitHub Actions', missing: 'the scope', env: { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY_ID: '123456' } },
    { ci: 'GitLab CI', missing: 'the project', env: { GITLAB_CI: 'true', CI_COMMIT_REF_SLUG: 'main' } },
    { ci: 'GitLab CI', missing: 'the scope', env: { GITLAB_CI: 'true', CI_PROJECT_ID: '77' } },
    { ci: 'Bitbucket Pipelines', missing: 'the repository', env: { BITBUCKET_BUILD_NUMBER: '5', BITBUCKET_PR_ID: '3' } },
    { ci: 'CircleCI', missing: 'the owner', env: { CIRCLECI: 'true', CIRCLE_PROJECT_REPONAME: 'api', CIRCLE_BRANCH: 'main' } },
    { ci: 'CircleCI', missing: 'the scope', env: { CIRCLECI: 'true', CIRCLE_PROJECT_USERNAME: 'acme', CIRCLE_PROJECT_REPONAME: 'api' } },
  ])('returns null when $ci leaves out $missing, so no two projects share an id', ({ env }) => {
    expect(detectCi(env)).toBeNull()
  })

  it('derives an id from CircleCI', () => {
    expect(
      detectCi({
        CIRCLECI: 'true',
        CIRCLE_PROJECT_USERNAME: 'acme',
        CIRCLE_PROJECT_REPONAME: 'api',
        CIRCLE_PR_NUMBER: '11',
        CIRCLE_SHA1: 'a1b2c3d',
      }),
    ).toEqual({ id: 'circle:acme:api:11', name: 'acme/api#11', commit: 'a1b2c3d' })
  })
})

describe('gitlabRefSlug', () => {
  it.each([
    ['Feature/Login_Page', 'feature-login-page'],
    ['-release/2.x-', 'release-2-x'],
    ['a'.repeat(70), 'a'.repeat(63)],
  ])('slugs %s like GitLab', (ref, slug) => {
    expect(gitlabRefSlug(ref)).toBe(slug)
  })
})
