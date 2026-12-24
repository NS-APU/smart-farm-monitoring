import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOOTSTRAP_QUALIFIERS, STACK_NAMES, readConfig } from '../lib/config.ts';

describe('IaC の設定（環境変数）', () => {
  it('何も指定しなければ、アカウントにもドメインにも依存しない', () => {
    expect(readConfig({})).toEqual({ environment: 'development' });
  });

  it('空白だけの値は、未指定として扱う', () => {
    expect(
      readConfig({ SFM_DOMAIN_NAME: '  ', SFM_HOSTED_ZONE_NAME: '', CDK_DEFAULT_ACCOUNT: ' ' }),
    ).toEqual({ environment: 'development' });
  });

  it('アカウントと、独自ドメイン・ホストゾーンを読み取る', () => {
    expect(
      readConfig({
        CDK_DEFAULT_ACCOUNT: '111111111111',
        SFM_DOMAIN_NAME: 'eval.example.com',
        SFM_HOSTED_ZONE_NAME: 'example.com',
        SFM_GITHUB_OIDC_PROVIDER_ARN:
          'arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com',
      }),
    ).toEqual({
      environment: 'development',
      account: '111111111111',
      domainName: 'eval.example.com',
      hostedZoneName: 'example.com',
      existingOidcProviderArn:
        'arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com',
    });
  });

  describe('Web Push の実配信（ADR-0019 の D-36）', () => {
    const PUBLIC_KEY = 'dummy-vapid-public-key';
    const SUBJECT = 'https://monitoring.example.test/';

    it('指定しなければ、設定に含めない（Web Push は、これまでどおり、購読を受け付けない。空白は、未指定として扱う）', () => {
      expect(readConfig({})).not.toHaveProperty('webPush');
      expect(readConfig({ SFM_WEB_PUSH_PUBLIC_KEY: ' ', SFM_WEB_PUSH_SUBJECT: '' })).toEqual({
        environment: 'development',
      });
    });

    it('SFM_WEB_PUSH_PUBLIC_KEY（公開鍵）と SFM_WEB_PUSH_SUBJECT（連絡先の https の URL）を、読み取る', () => {
      expect(
        readConfig({ SFM_WEB_PUSH_PUBLIC_KEY: PUBLIC_KEY, SFM_WEB_PUSH_SUBJECT: SUBJECT }),
      ).toMatchObject({ webPush: { publicKey: PUBLIC_KEY, subject: SUBJECT } });
    });

    it('どちらか片方だけの指定は、エラー（実配信には、2 つとも必要）', () => {
      expect(() => readConfig({ SFM_WEB_PUSH_PUBLIC_KEY: PUBLIC_KEY })).toThrow(
        'SFM_WEB_PUSH_PUBLIC_KEY と SFM_WEB_PUSH_SUBJECT',
      );
      expect(() => readConfig({ SFM_WEB_PUSH_SUBJECT: SUBJECT })).toThrow(
        'SFM_WEB_PUSH_PUBLIC_KEY と SFM_WEB_PUSH_SUBJECT',
      );
    });

    it.each(['mailto:person@example.test', 'http://monitoring.example.test/', 'monitoring'])(
      '連絡先は、https の URL のみ（%s は、エラー。個人のメールアドレスを、設定に持たない）',
      (subject) => {
        expect(() =>
          readConfig({ SFM_WEB_PUSH_PUBLIC_KEY: PUBLIC_KEY, SFM_WEB_PUSH_SUBJECT: subject }),
        ).toThrow('SFM_WEB_PUSH_SUBJECT');
      },
    );
  });

  describe('ログインの失敗の制限（接続元ごと。D-44）', () => {
    it('指定しなければ、設定に含めない（アプリの既定の、失敗 5 回 / 15 分）。空白は、未指定として扱う', () => {
      expect(readConfig({})).not.toHaveProperty('loginFailureLimit');
      expect(readConfig({})).not.toHaveProperty('loginFailureWindowMinutes');
      expect(
        readConfig({ SFM_LOGIN_FAILURE_LIMIT: ' ', SFM_LOGIN_FAILURE_WINDOW_MINUTES: '' }),
      ).toEqual({ environment: 'development' });
    });

    it('SFM_LOGIN_FAILURE_LIMIT・SFM_LOGIN_FAILURE_WINDOW_MINUTES を読み取る（片方だけも可）', () => {
      expect(
        readConfig({ SFM_LOGIN_FAILURE_LIMIT: '10', SFM_LOGIN_FAILURE_WINDOW_MINUTES: '30' }),
      ).toMatchObject({ loginFailureLimit: 10, loginFailureWindowMinutes: 30 });
      expect(readConfig({ SFM_LOGIN_FAILURE_LIMIT: '8' })).toMatchObject({
        loginFailureLimit: 8,
      });
    });

    it.each([
      ['SFM_LOGIN_FAILURE_LIMIT', '1'],
      ['SFM_LOGIN_FAILURE_LIMIT', '100'],
      ['SFM_LOGIN_FAILURE_WINDOW_MINUTES', '1'],
      ['SFM_LOGIN_FAILURE_WINDOW_MINUTES', '1440'],
    ])('境界値: %s=%s は、有効', (name, value) => {
      expect(() => readConfig({ [name]: value })).not.toThrow();
    });

    it.each([
      ['SFM_LOGIN_FAILURE_LIMIT', '0'],
      ['SFM_LOGIN_FAILURE_LIMIT', '101'],
      ['SFM_LOGIN_FAILURE_LIMIT', '2.5'],
      ['SFM_LOGIN_FAILURE_LIMIT', 'many'],
      ['SFM_LOGIN_FAILURE_WINDOW_MINUTES', '0'],
      ['SFM_LOGIN_FAILURE_WINDOW_MINUTES', '1441'],
      ['SFM_LOGIN_FAILURE_WINDOW_MINUTES', '-1'],
    ])('範囲外・不正な値は、エラー: %s=%s', (name, value) => {
      expect(() => readConfig({ [name]: value })).toThrow(name);
    });
  });

  it('サイトの環境（SFM_ENVIRONMENT）は、development（既定）か production。空白は、未指定。それ以外は、エラー', () => {
    expect(readConfig({ SFM_ENVIRONMENT: 'production' }).environment).toBe('production');
    expect(readConfig({ SFM_ENVIRONMENT: 'development' }).environment).toBe('development');
    expect(readConfig({ SFM_ENVIRONMENT: ' ' }).environment).toBe('development');
    expect(() => readConfig({ SFM_ENVIRONMENT: 'prod' })).toThrow('SFM_ENVIRONMENT');
    expect(() => readConfig({ SFM_ENVIRONMENT: 'evaluation' })).toThrow('SFM_ENVIRONMENT');
  });

  it('ファイルサーバーの関数の同時実行数の上限（SFM_FILE_SERVER_RESERVED_CONCURRENCY）は、1〜1000 の整数。空白・未指定は、未指定。範囲外・整数でない値は、エラー', () => {
    expect(readConfig({}).fileServerReservedConcurrency).toBeUndefined();
    expect(
      readConfig({ SFM_FILE_SERVER_RESERVED_CONCURRENCY: ' ' }).fileServerReservedConcurrency,
    ).toBeUndefined();
    expect(
      readConfig({ SFM_FILE_SERVER_RESERVED_CONCURRENCY: '3' }).fileServerReservedConcurrency,
    ).toBe(3);
    expect(
      readConfig({ SFM_FILE_SERVER_RESERVED_CONCURRENCY: '1000' }).fileServerReservedConcurrency,
    ).toBe(1000);
    for (const value of ['0', '1001', '1.5', 'abc']) {
      expect(() => readConfig({ SFM_FILE_SERVER_RESERVED_CONCURRENCY: value }), value).toThrow(
        'SFM_FILE_SERVER_RESERVED_CONCURRENCY',
      );
    }
  });

  it('スタックの名前: 開発サイトの既存の名前は、変えない。本番サイトは、別の名前（削除のコマンドが、*Evaluation* で選ぶため、Evaluation を含む）', () => {
    expect(STACK_NAMES.development).toEqual({
      data: 'SfmData',
      evaluation: 'SfmEvaluation',
      certificate: 'SfmEvaluationCertificate',
      fileServer: 'SfmFileServer',
    });
    expect(STACK_NAMES.production).toEqual({
      data: 'SfmProductionData',
      evaluation: 'SfmProductionEvaluation',
      certificate: 'SfmProductionEvaluationCertificate',
      fileServer: 'SfmProductionFileServer',
    });
    const all = [
      ...Object.values(STACK_NAMES.development),
      ...Object.values(STACK_NAMES.production),
    ];
    expect(new Set(all).size).toBe(all.length);
    expect(STACK_NAMES.production.evaluation).toContain('Evaluation');
    expect(STACK_NAMES.production.certificate).toContain('Evaluation');
  });

  it('ドメイン名とホストゾーン名は、片方だけの指定を許さない', () => {
    expect(() =>
      readConfig({ CDK_DEFAULT_ACCOUNT: '1', SFM_DOMAIN_NAME: 'eval.example.com' }),
    ).toThrow('2 つとも');
    expect(() =>
      readConfig({ CDK_DEFAULT_ACCOUNT: '1', SFM_HOSTED_ZONE_NAME: 'example.com' }),
    ).toThrow('2 つとも');
  });

  it('独自ドメインには、AWS の認証（アカウントの特定）が必要', () => {
    expect(() =>
      readConfig({ SFM_DOMAIN_NAME: 'eval.example.com', SFM_HOSTED_ZONE_NAME: 'example.com' }),
    ).toThrow('アカウントの特定');
  });

  it('bootstrap の識別子: 環境ごとに別。開発サイトは既定のまま。本番サイト用の bootstrap のコマンドは、同じ識別子を使う', () => {
    expect(BOOTSTRAP_QUALIFIERS.development).toBe('hnb659fds');
    expect(BOOTSTRAP_QUALIFIERS.production).not.toBe(BOOTSTRAP_QUALIFIERS.development);
    // `cdk bootstrap --qualifier` の制約: 英数字のみ・10 文字以下
    for (const qualifier of Object.values(BOOTSTRAP_QUALIFIERS)) {
      expect(qualifier).toMatch(/^[a-z0-9]{1,10}$/);
    }
    const scripts = (
      JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as {
        scripts: Record<string, string>;
      }
    ).scripts;
    for (const name of ['bootstrap:production', 'bootstrap:production:certificate']) {
      expect(scripts[name]).toContain(`--qualifier ${BOOTSTRAP_QUALIFIERS.production} `);
      expect(scripts[name]).toContain(
        `--toolkit-stack-name CDKToolkit-${BOOTSTRAP_QUALIFIERS.production}`,
      );
    }
    // 既存の bootstrap（開発サイト）は、識別子を指定しない（既定のまま）
    expect(scripts.bootstrap).not.toContain('--qualifier');
    expect(scripts['bootstrap:certificate']).not.toContain('--qualifier');
  });

  it('API の関数の同時実行数の上限（SFM_API_RESERVED_CONCURRENCY）は、1〜1000 の整数。空白・未指定は、未指定。範囲外・整数でない値は、エラー', () => {
    expect(readConfig({}).apiReservedConcurrency).toBeUndefined();
    expect(
      readConfig({ SFM_API_RESERVED_CONCURRENCY: ' ' }).apiReservedConcurrency,
    ).toBeUndefined();
    expect(readConfig({ SFM_API_RESERVED_CONCURRENCY: '3' }).apiReservedConcurrency).toBe(3);
    expect(readConfig({ SFM_API_RESERVED_CONCURRENCY: '1000' }).apiReservedConcurrency).toBe(1000);
    for (const value of ['0', '1001', '1.5', 'abc']) {
      expect(() => readConfig({ SFM_API_RESERVED_CONCURRENCY: value }), value).toThrow(
        'SFM_API_RESERVED_CONCURRENCY',
      );
    }
  });
});
