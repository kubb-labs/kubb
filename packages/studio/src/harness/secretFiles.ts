import path from 'node:path'

const SECRET_FOLDERS = new Set(['.git', '.ssh', '.aws', '.kube', '.gnupg', '.docker', '.kubb'])
const SECRET_FILES = [
  /^\.env(\.|$)/,
  /\.(crt|pem|key|p12|pfx|cer|der)$/,
  /^\.(npmrc|netrc)$/,
  /^credentials.*\.(json|yaml|yml)$/s,
  /^secrets?\./,
  /^(token|auth)\.json$/,
  /^kubeconfig/,
  /\.tfvars(\.json)?$/,
  /^service-account.*\.json$/s,
  /\.tfstate$/,
]

/**
 * Whether `file` holds credentials by its name or by a folder it sits in, such as `.env` or anything under `.ssh`.
 */
export function isSecretFile(file: string): boolean {
  const { dir, base } = path.parse(file)

  return SECRET_FILES.some((pattern) => pattern.test(base)) || dir.split(/[\\/]/).some((folder) => SECRET_FOLDERS.has(folder))
}
