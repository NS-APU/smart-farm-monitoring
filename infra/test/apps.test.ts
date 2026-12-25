import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type App, Stack } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvaluationApp, createGithubOidcApp } from '../lib/apps.ts';
import { BOOTSTRAP_QUALIFIERS, GITHUB_SUBJECT_PREFIX } from '../lib/config.ts';

// スタックの名前だけを確かめるテスト。Lambda のコードのまとめ（esbuild）は、スタックを作るたびに走り、CPU を使う。
// まとめの確認は、bundle-lambda.test.ts で行うため、ここでは省く（CDK のコンテキストを、環境変数で渡す）。
// 重いテストが、ほかのテストと並列に動くとき、時間の上限を超えることを避ける（上限は、緩めない）
beforeAll(() => {
  process.env.CDK_CONTEXT_JSON = JSON.stringify({ 'aws:cdk:bundling-stacks': [] });
});
afterAll(() => {
  delete process.env.CDK_CONTEXT_JSON;
});

function assets(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sfm-infra-apps-'));
  writeFileSync(join(dir, 'index.html'), '<title>test</title>');
  return dir;
}

function stackNames(app: App): string[] {
  return app.node.children.map((child) => child.node.id).sort();
}

function stackOf(app: App, id: string): Stack {
  const child = app.node.findChild(id);
  if (!Stack.isStack(child)) {
    throw new Error(`スタックではありません: ${id}`);
  }
  return child;
}

describe('CDK アプリの組み立て', () => {
  it('評価環境: 設定がなければ、データ・ファイルサーバー・評価環境のスタックだけを作る（アカウントに依存しない）', () => {
    const app = createEvaluationApp({}, assets());
    expect(stackNames(app)).toEqual(['SfmData', 'SfmEvaluation', 'SfmFileServer']);
  });

  it('評価環境: ログインの失敗の制限（SFM_LOGIN_FAILURE_LIMIT・SFM_LOGIN_FAILURE_WINDOW_MINUTES）を、API の Lambda の環境変数に渡す。指定しなければ、5 回 / 15 分', () => {
    const variablesOf = (app: App): Record<string, unknown> => {
      const stack = stackOf(app, 'SfmEvaluation');
      const functions = Object.values(
        Template.fromStack(stack).findResources('AWS::Lambda::Function') as Record<
          string,
          { Properties: { Environment?: { Variables: Record<string, unknown> } } }
        >,
      );
      return (
        functions.find((resource) => resource.Properties.Environment?.Variables.APP_MODE)
          ?.Properties.Environment?.Variables ?? {}
      );
    };

    const specified = variablesOf(
      createEvaluationApp(
        { SFM_LOGIN_FAILURE_LIMIT: '12', SFM_LOGIN_FAILURE_WINDOW_MINUTES: '45' },
        assets(),
      ),
    );
    const unspecified = variablesOf(createEvaluationApp({}, assets()));

    expect(specified).toMatchObject({
      LOGIN_FAILURE_LIMIT: '12',
      LOGIN_FAILURE_WINDOW_MINUTES: '45',
    });
    expect(unspecified).toMatchObject({
      LOGIN_FAILURE_LIMIT: '5',
      LOGIN_FAILURE_WINDOW_MINUTES: '15',
    });
  });

  it('評価環境: Web Push の実配信（SFM_WEB_PUSH_PUBLIC_KEY・SFM_WEB_PUSH_SUBJECT）を、API・ジョブの両方の Lambda の環境変数に渡す。指定しなければ、渡さない（ダミー）', () => {
    const variablesOf = (app: App): Record<string, unknown>[] => {
      const stack = stackOf(app, 'SfmEvaluation');
      return Object.values(
        Template.fromStack(stack).findResources('AWS::Lambda::Function') as Record<
          string,
          { Properties: { Environment?: { Variables: Record<string, unknown> } } }
        >,
      )
        .filter((resource) => resource.Properties.Environment?.Variables.APP_MODE !== undefined)
        .map((resource) => resource.Properties.Environment?.Variables ?? {});
    };

    const specified = variablesOf(
      createEvaluationApp(
        {
          SFM_WEB_PUSH_PUBLIC_KEY: 'dummy-vapid-public-key',
          SFM_WEB_PUSH_SUBJECT: 'https://monitoring.example.test/',
        },
        assets(),
      ),
    );
    const unspecified = variablesOf(createEvaluationApp({}, assets()));

    expect(specified).toHaveLength(2);
    for (const variables of specified) {
      expect(variables).toMatchObject({
        WEB_PUSH_DELIVERY: 'vapid',
        WEB_PUSH_PUBLIC_KEY: 'dummy-vapid-public-key',
        WEB_PUSH_SUBJECT: 'https://monitoring.example.test/',
      });
    }
    for (const variables of unspecified) {
      expect(variables).not.toHaveProperty('WEB_PUSH_DELIVERY');
      expect(variables).not.toHaveProperty('WEB_PUSH_PUBLIC_KEY');
      expect(variables).not.toHaveProperty('WEB_PUSH_SUBJECT');
    }
  });

  it('評価環境: アカウントだけを指定しても、証明書のスタックは作らない', () => {
    const app = createEvaluationApp({ CDK_DEFAULT_ACCOUNT: '111111111111' }, assets());
    expect(stackNames(app)).toEqual(['SfmData', 'SfmEvaluation', 'SfmFileServer']);
  });

  it('評価環境: 独自ドメインを指定すると、証明書（us-east-1）のスタックも作る', () => {
    const app = createEvaluationApp(
      {
        CDK_DEFAULT_ACCOUNT: '111111111111',
        SFM_DOMAIN_NAME: 'eval.example.com',
        SFM_HOSTED_ZONE_NAME: 'example.com',
      },
      assets(),
    );
    expect(stackNames(app)).toEqual([
      'SfmData',
      'SfmEvaluation',
      'SfmEvaluationCertificate',
      'SfmFileServer',
    ]);
    const regions = app
      .synth()
      .stacks.map((stack) => `${stack.stackName}:${stack.environment.region}`);
    expect(regions.sort()).toEqual([
      'SfmData:ap-northeast-1',
      'SfmEvaluation:ap-northeast-1',
      'SfmEvaluationCertificate:us-east-1',
      'SfmFileServer:ap-northeast-1',
    ]);
  });

  it('評価環境: 設定の誤り（ドメインだけの指定）は、エラーにする', () => {
    expect(() => createEvaluationApp({ SFM_DOMAIN_NAME: 'eval.example.com' }, assets())).toThrow(
      '2 つとも',
    );
  });

  it('GitHub の OIDC: ロールのスタックを作る。既存のプロバイダーの ARN も使える', () => {
    expect(stackNames(createGithubOidcApp({}))).toEqual(['SfmGithubOidc']);
    const arn = 'arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com';
    const app = createGithubOidcApp({
      CDK_DEFAULT_ACCOUNT: '111111111111',
      SFM_GITHUB_OIDC_PROVIDER_ARN: arn,
    });
    expect(stackNames(app)).toEqual(['SfmGithubOidc']);
    const template = app.synth().getStackByName('SfmGithubOidc').template as {
      Resources: Record<string, { Type: string }>;
    };
    expect(Object.values(template.Resources).some((r) => r.Type === 'AWS::IAM::OIDCProvider')).toBe(
      false,
    );
  });

  it('GitHub の OIDC: このリポジトリの GitHub のトークンの sub（不変の ID の形式）を、ロールの信頼条件にする', () => {
    const app = createGithubOidcApp({});
    const template = app.synth().getStackByName('SfmGithubOidc').template as {
      Resources: Record<
        string,
        {
          Type: string;
          Properties: {
            AssumeRolePolicyDocument?: {
              Statement: { Condition: { StringEquals: Record<string, string> } }[];
            };
          };
        }
      >;
    };
    const role = Object.values(template.Resources).find((r) => r.Type === 'AWS::IAM::Role');
    const sub =
      role?.Properties.AssumeRolePolicyDocument?.Statement[0]?.Condition.StringEquals[
        'token.actions.githubusercontent.com:sub'
      ];
    expect(sub).toBe(`${GITHUB_SUBJECT_PREFIX}:environment:development`);
    // 不変の ID の形式: repo:<組織>@<組織の ID>/<リポジトリ>@<リポジトリの ID>
    expect(sub).toMatch(/^repo:[^@/]+@\d+\/[^@/]+@\d+:environment:development$/);
  });

  it('評価環境のスタックに、コスト配分用のタグ（Project・Environment・ManagedBy）が付く。Environment は、サイトの環境', () => {
    for (const environment of ['development', 'production'] as const) {
      const app = createEvaluationApp({ SFM_ENVIRONMENT: environment }, assets());
      const dataStack = app.synth().stacks.find((stack) => stack.stackName.endsWith('Data'));
      const template = dataStack?.template as {
        Resources: Record<
          string,
          { Type: string; Properties: { Tags?: { Key: string; Value: string }[] } }
        >;
      };
      const table = Object.values(template.Resources).find(
        (r) => r.Type === 'AWS::DynamoDB::Table',
      );
      expect(table?.Properties.Tags).toEqual(
        expect.arrayContaining([
          { Key: 'Project', Value: 'smart-farm-monitoring' },
          { Key: 'Environment', Value: environment },
          { Key: 'ManagedBy', Value: 'cdk' },
        ]),
      );
    }
  });

  it('GitHub の OIDC のスタックは、アカウント共通（開発・本番のロールを持つ）。タグは、Project・ManagedBy', () => {
    const app = createGithubOidcApp({});
    const template = app.synth().getStackByName('SfmGithubOidc').template as {
      Resources: Record<
        string,
        { Type: string; Properties: { Tags?: { Key: string; Value: string }[] } }
      >;
    };
    const roles = Object.values(template.Resources).filter((r) => r.Type === 'AWS::IAM::Role');
    expect(roles).toHaveLength(2);
    for (const role of roles) {
      expect(role.Properties.Tags).toEqual(
        expect.arrayContaining([
          { Key: 'Project', Value: 'smart-farm-monitoring' },
          { Key: 'ManagedBy', Value: 'cdk' },
        ]),
      );
    }
  });

  it('秘密情報（パラメータストア）のパスの接頭辞は、サイトの環境ごとに分ける（開発 /sfm/development/・本番 /sfm/production/）。Lambda の環境変数と、IAM のリソースに入る', () => {
    const resourcesOf = (app: App, stackName: string) =>
      Template.fromStack(stackOf(app, stackName)).toJSON().Resources as Record<
        string,
        { Type: string; Properties: Record<string, unknown> }
      >;
    const development = resourcesOf(createEvaluationApp({}, assets()), 'SfmEvaluation');
    const production = resourcesOf(
      createEvaluationApp({ SFM_ENVIRONMENT: 'production' }, assets()),
      'SfmProductionEvaluation',
    );

    expect(JSON.stringify(development)).toContain('/sfm/development/');
    expect(JSON.stringify(development)).not.toContain('/sfm/production/');
    expect(JSON.stringify(production)).toContain('/sfm/production/');
    expect(JSON.stringify(production)).not.toContain('/sfm/development/');
    // IAM のリソースは、環境のパスの下だけ
    expect(JSON.stringify(development)).toContain('parameter/sfm/development/*');
    expect(JSON.stringify(production)).toContain('parameter/sfm/production/*');
  });

  it('本番サイト（SFM_ENVIRONMENT=production）: 開発サイトとは別の名前のスタックを作る（データ・ユーザー・URL を共有しない）', () => {
    const production = createEvaluationApp({ SFM_ENVIRONMENT: 'production' }, assets());
    const development = createEvaluationApp({}, assets());

    expect(stackNames(production)).toEqual([
      'SfmProductionData',
      'SfmProductionEvaluation',
      'SfmProductionFileServer',
    ]);
    expect(stackNames(development)).toEqual(['SfmData', 'SfmEvaluation', 'SfmFileServer']);
    const shared = stackNames(production).filter((name) => stackNames(development).includes(name));
    expect(shared).toEqual([]);
  });

  it('ファイルサーバー（ADR-0027）: 評価環境とは別のスタックで、環境ごとに作る。本番サイトだけ、削除の保護がある。同時実行数の上限（SFM_FILE_SERVER_RESERVED_CONCURRENCY）を、関数に渡す', () => {
    const fileServerOf = (env: Record<string, string>, name: string) => {
      const stack = stackOf(createEvaluationApp(env, assets()), name);
      return { stack, template: Template.fromStack(stack) };
    };

    const development = fileServerOf({}, 'SfmFileServer');
    const production = fileServerOf({ SFM_ENVIRONMENT: 'production' }, 'SfmProductionFileServer');
    const limited = fileServerOf({ SFM_FILE_SERVER_RESERVED_CONCURRENCY: '4' }, 'SfmFileServer');

    expect(development.stack.terminationProtection).toBe(false);
    expect(production.stack.terminationProtection).toBe(true);
    development.template.hasResourceProperties('AWS::Lambda::Function', {
      ReservedConcurrentExecutions: 10,
    });
    limited.template.hasResourceProperties('AWS::Lambda::Function', {
      ReservedConcurrentExecutions: 4,
    });
    // 環境ごとに、秘密情報のパスを分ける（開発サイトが、本番サイトのトークンを読めない）
    expect(JSON.stringify(development.template.toJSON())).toContain('/sfm/development/');
    expect(JSON.stringify(production.template.toJSON())).toContain('/sfm/production/');
    expect(JSON.stringify(production.template.toJSON())).not.toContain('/sfm/development/');
  });

  it('画面から置くファイルの保管先: 開発・本番とも、評価環境の API の Lambda に、そのサイトのファイルサーバーのバケットを渡す（環境変数と、PutObject の権限）。評価環境が、ファイルサーバーに依存する', () => {
    const apiOf = (env: Record<string, string>, evaluationName: string) => {
      const app = createEvaluationApp(env, assets());
      const stack = stackOf(app, evaluationName);
      const json = Template.fromStack(stack).toJSON() as {
        Resources: Record<string, { Type: string; Properties: Record<string, unknown> }>;
      };
      const api = Object.entries(json.Resources).find(
        ([id, resource]) =>
          id.startsWith('ApiFunction') &&
          resource.Type === 'AWS::Lambda::Function' &&
          !id.includes('ServiceRole'),
      );
      return { api, text: JSON.stringify(json), stack };
    };

    const development = apiOf({}, 'SfmEvaluation');
    const production = apiOf({ SFM_ENVIRONMENT: 'production' }, 'SfmProductionEvaluation');

    expect(JSON.stringify(development.api?.[1].Properties)).toContain('HOSTED_FILE_SERVER_BUCKET');
    expect(development.text).toContain('SfmFileServer:');
    expect(production.text).toContain('SfmProductionFileServer:');
    expect(production.text).not.toContain('SfmFileServer:');
    expect(development.stack.dependencies.map((item) => item.node.id)).toContain('SfmFileServer');
    expect(production.stack.dependencies.map((item) => item.node.id)).toContain(
      'SfmProductionFileServer',
    );
  });

  it('ファイルサーバーは、評価環境のスタックに含まれない（評価環境を作り直しても、URL・ファイルが変わらない）', () => {
    const app = createEvaluationApp({}, assets());
    const evaluation = Template.fromStack(stackOf(app, 'SfmEvaluation')).toJSON();

    expect(JSON.stringify(evaluation)).not.toContain('hosted-file-server');
    expect(JSON.stringify(evaluation)).not.toContain('HostedFileServer');
  });

  it('本番サイト: 独自ドメインを指定すると、本番用の名前の証明書（us-east-1）のスタックも作る', () => {
    const app = createEvaluationApp(
      {
        SFM_ENVIRONMENT: 'production',
        CDK_DEFAULT_ACCOUNT: '111111111111',
        SFM_DOMAIN_NAME: 'prod.example.com',
        SFM_HOSTED_ZONE_NAME: 'example.com',
      },
      assets(),
    );

    expect(stackNames(app)).toEqual([
      'SfmProductionData',
      'SfmProductionEvaluation',
      'SfmProductionEvaluationCertificate',
      'SfmProductionFileServer',
    ]);
  });

  it('本番サイトは、デモ用の HTTP 配信の Lambda を作らない。開発サイトは、作る（実データを扱う環境に、合成データを入れない。ADR-0013）', () => {
    const resourcesOf = (environment: 'development' | 'production') => {
      const app = createEvaluationApp({ SFM_ENVIRONMENT: environment }, assets());
      const stack = app.synth().stacks.find((item) => item.stackName.endsWith('Evaluation'));
      const template = stack?.template as {
        Resources: Record<string, { Type: string }>;
        Outputs?: Record<string, unknown>;
      };
      return {
        demoIds: Object.keys(template.Resources).filter((id) => id.includes('DemoFeed')),
        outputs: Object.keys(template.Outputs ?? {}),
        buckets: Object.values(template.Resources).filter((r) => r.Type === 'AWS::S3::Bucket')
          .length,
      };
    };

    const development = resourcesOf('development');
    const production = resourcesOf('production');

    expect(development.demoIds.length).toBeGreaterThan(0);
    expect(development.outputs).toContain('DemoFeedUrl');
    expect(production.demoIds).toEqual([]);
    expect(production.outputs).not.toContain('DemoFeedUrl');
    // ファイルサーバーのモックの S3（バケット・デモ用の S3 に置く Lambda）は、どちらにもない（ADR-0025）
    for (const result of [development, production]) {
      expect(result.outputs).not.toContain('FileServerBucketName');
      expect(result.outputs).not.toContain('DemoFeedFunctionName');
    }
    expect(production.buckets).toBe(development.buckets);
  });

  it('サイトの環境の指定が不正なら、エラーにする', () => {
    expect(() => createEvaluationApp({ SFM_ENVIRONMENT: 'staging' }, assets())).toThrow(
      'SFM_ENVIRONMENT',
    );
  });

  it('評価環境のスタックは、環境ごとの bootstrap の識別子で合成する（証明書の us-east-1 のスタックも同じ）', () => {
    for (const environment of ['development', 'production'] as const) {
      const app = createEvaluationApp(
        {
          SFM_ENVIRONMENT: environment,
          CDK_DEFAULT_ACCOUNT: '111111111111',
          SFM_DOMAIN_NAME: 'www.example.com',
          SFM_HOSTED_ZONE_NAME: 'example.com',
        },
        assets(),
      );
      const stacks = app.synth().stacks;
      expect(stacks.length).toBeGreaterThanOrEqual(4);
      const qualifier = BOOTSTRAP_QUALIFIERS[environment];
      for (const stack of stacks) {
        const parameters = (stack.template as { Parameters?: Record<string, { Default?: string }> })
          .Parameters;
        expect(parameters?.BootstrapVersion?.Default).toBe(`/cdk-bootstrap/${qualifier}/version`);
        // 資産の公開・デプロイに使う bootstrap のロールの識別子も、同じ
        expect(JSON.stringify(stack.assumeRoleArn ?? '')).toContain(`cdk-${qualifier}-`);
        expect(stack.cloudFormationExecutionRoleArn ?? '').toContain(`cdk-${qualifier}-`);
        // ホストゾーンの検索などに使う、ルックアップ用のロールも、同じ識別子
        expect(stack.lookupRole?.arn ?? '').toContain(`cdk-${qualifier}-lookup-role-`);
      }
      // 資産の公開用のロール（ファイル・イメージ）も、同じ識別子
      const assetManifests = app
        .synth()
        .artifacts.filter((artifact) => artifact.constructor.name === 'AssetManifestArtifact');
      expect(assetManifests.length).toBeGreaterThan(0);
      for (const manifest of assetManifests) {
        const file = (manifest as unknown as { file: string }).file;
        const roles = [...readFileSync(file, 'utf8').matchAll(/"assumeRoleArn":\s*"([^"]+)"/g)].map(
          (match) => match[1] ?? '',
        );
        expect(roles.length).toBeGreaterThan(0);
        for (const role of roles) {
          expect(role).toContain(`cdk-${qualifier}-file-publishing-role-`);
        }
      }
    }
  });

  it('API の関数の同時実行数の上限（SFM_API_RESERVED_CONCURRENCY）を、評価環境の API の Lambda に渡す。未指定は、既定（20）。独自ドメインありでも渡る', () => {
    const apiReserved = (env: Record<string, string>): unknown[] => {
      const stack = stackOf(createEvaluationApp(env, assets()), 'SfmEvaluation');
      const resources = Template.fromStack(stack).findResources('AWS::Lambda::Function') as Record<
        string,
        { Properties: { ReservedConcurrentExecutions?: number } }
      >;
      return Object.entries(resources)
        .filter(([id]) => id.startsWith('ApiFunction'))
        .map(([, resource]) => resource.Properties.ReservedConcurrentExecutions);
    };

    expect(apiReserved({})).toEqual([20]);
    expect(apiReserved({ SFM_API_RESERVED_CONCURRENCY: '6' })).toEqual([6]);
    expect(
      apiReserved({
        SFM_API_RESERVED_CONCURRENCY: '6',
        CDK_DEFAULT_ACCOUNT: '111111111111',
        SFM_DOMAIN_NAME: 'eval.example.com',
        SFM_HOSTED_ZONE_NAME: 'example.com',
      }),
    ).toEqual([6]);
  });
});
