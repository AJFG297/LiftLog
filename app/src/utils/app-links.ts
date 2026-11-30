export const APP_SCHEME = 'liftlog';

export const FORZA_REPO_URL = 'https://github.com/AJFG297/LiftLog';
export const FORZA_DOCS_BASE_URL = `${FORZA_REPO_URL}/blob/main/docs/`;
export const FORZA_DISCUSSIONS_URL = `${FORZA_REPO_URL}/discussions`;
export const FORZA_PRIVACY_POLICY_URL = `${FORZA_REPO_URL}/blob/main/docs/PrivacyPolicy.md`;

export function buildBugReportUrl({
  appVersion,
  platformOs,
  platformVersion,
}: {
  appVersion: string;
  platformOs: string;
  platformVersion: string | number;
}): string {
  return `${FORZA_REPO_URL}/issues/new?assignees=&labels=bug&projects=&template=bug_report.yaml&app-version=${encodeURIComponent(appVersion)}&platform=${encodeURIComponent(platformOs)}&os-version=${encodeURIComponent(platformVersion)}`;
}
