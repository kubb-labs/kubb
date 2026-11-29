import type { Security } from './types.ts'

/**
 * The rules Kubb starts from. A `security` config adds to them.
 */
export const defaultSecurity = {
  read: {
    allow: ['.'],
    deny: [
      '.env',
      '.env.*',
      '*.{crt,pem,key,p12,pfx,cer,der}',
      '.npmrc',
      '.netrc',
      'credentials*.{json,yaml,yml}',
      'secret.*',
      'secrets.*',
      'token.json',
      'auth.json',
      'kubeconfig*',
      '*.tfvars',
      '*.tfvars.json',
      'service-account*.json',
      '*.tfstate',
      '**/.git/**',
      '**/.ssh/**',
      '**/.aws/**',
      '**/.kube/**',
      '**/.gnupg/**',
      '**/.docker/**',
      '**/.kubb/**',
    ],
    extensions: ['.json', '.yaml', '.yml', '.md'],
  },
  net: { public: true },
} as const satisfies Security
