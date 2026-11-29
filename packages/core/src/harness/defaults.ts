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
        'secrets.*',
        'service-account*.json',
        '*.tfstate',
        '**/.git/**',
        '**/.ssh/**',
        '**/.aws/**',
        '**/.kube/**',
        '**/.gnupg/**',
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
