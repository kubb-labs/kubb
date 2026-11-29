import type { Security } from './types.ts'

/**
 * The sets Kubb starts from. A `security` config adds to them.
 */
export const defaultSecurity = {
  default: {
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
        '*secret*.{json,yaml,yml}',
        '*token*.{json,yaml,yml}',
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
  },
  cli: { net: true },
  sandbox: { read: false },
  managed: { read: false },
} as const satisfies Security
