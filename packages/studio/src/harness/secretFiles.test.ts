import { describe, expect, it } from 'vitest'
import { isSecretFile } from './secretFiles.ts'

describe('isSecretFile', () => {
  it.each([
    '.env',
    '.env.local',
    'certs/server.key',
    'certs/ca.pem',
    '.npmrc',
    'credentials.json',
    'credentials-prod.yaml',
    'k8s/secret.yaml',
    'secrets.yaml',
    'token.json',
    'auth.json',
    'kubeconfig.yaml',
    'prod.tfvars',
    'terraform.tfvars.json',
    'service-account-ci.json',
    'terraform.tfstate',
    '.git/config',
    '.ssh/known.json',
    'home/.aws/config.json',
    '.docker/config.json',
    '.kubb/telemetry.json',
  ])('is true for %s', (file) => {
    expect(isSecretFile(`/project/${file}`)).toBe(true)
  })

  it.each(['openapi.yaml', 'schemas/Pet.json', 'environment.yaml', 'secretary.yaml', 'my-token.json', '.github/openapi.yaml', 'secrets.d/Pet.yaml'])(
    'is false for %s',
    (file) => {
      expect(isSecretFile(`/project/${file}`)).toBe(false)
    },
  )
})
