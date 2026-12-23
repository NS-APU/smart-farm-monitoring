/**
 * Lambda の関数のコードを、esbuild の JS API で、1 ファイルにまとめる（cdk synth・deploy の中で実行する）。
 * CDK の NodejsFunction は、pnpm のプロジェクトで、`pnpm exec esbuild` をシェル経由で呼ぶため、
 * Windows の pnpm のシムで失敗する。JS API で呼べば、Windows・Linux のどちらでも、同じように動く（Docker も不要）。
 * テストでは、CDK のコンテキスト `aws:cdk:bundling-stacks` を空にして、バンドルを省く。
 *
 * - AWS SDK も、まとめに含める（Lambda の実行環境の SDK の版は、変わりうる。テストした版を、そのまま動かすため）
 * - ソースマップ（index.js.map。`sourcesContent` は含めない）を同梱する。minify 後のスタックの行・桁を、元のソースの位置に読み替えるため。
 *   読み替えは、Lambda の環境変数 `SOURCE_MAP_ENVIRONMENT`（NODE_OPTIONS=--enable-source-maps）で有効になる
 * - 資産のハッシュは、まとめた出力で決める（既定のソースのディレクトリのハッシュでは、ディレクトリの外のコード（application・
 *   infrastructure など）だけが変わったとき、デプロイしても、Lambda のコードが更新されない）
 */

import { basename, dirname, join } from 'node:path';
import { AssetHashType, DockerImage } from 'aws-cdk-lib';
import { Code } from 'aws-cdk-lib/aws-lambda';
import { buildSync } from 'esbuild';

/**
 * バンドルのソースマップを、Node が使うための環境変数（バンドルする Lambda のすべてに付ける）。
 * コールドスタートへの影響は未計測。遅い場合は、この環境変数だけを外せば戻せる（マップは残る）。
 */
export const SOURCE_MAP_ENVIRONMENT = { NODE_OPTIONS: '--enable-source-maps' } as const;

/** `entry`（TypeScript）を、同じディレクトリを資産のもとにして、`index.js` にまとめた Code を返す。 */
export function bundledLambdaCode(entry: string): Code {
  return Code.fromAsset(dirname(entry), {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      // ローカルでバンドルできるため、Docker のイメージは使わない（型の要求を満たすための指定）
      image: DockerImage.fromRegistry('public.ecr.aws/docker/library/node:24'),
      // 入口のファイル名を、まとめのオプションに入れる。CDK は、同じディレクトリ・同じオプションのまとめを、使い回す
      // （`tryBundle` の関数は、同じかどうかの判定に含まれない）。入れないと、2 つ目以降の Lambda が、1 つ目のコードで動く
      // （ジョブの Lambda が、API のコードで動いた）。この値は、まとめの中身には使われない
      environment: { SFM_BUNDLE_ENTRY: basename(entry) },
      local: {
        tryBundle(outputDir: string): boolean {
          buildSync({
            entryPoints: [entry],
            bundle: true,
            platform: 'node',
            target: 'node24',
            format: 'cjs',
            minify: true,
            sourcemap: 'linked',
            sourcesContent: false,
            legalComments: 'none',
            outfile: join(outputDir, 'index.js'),
            logLevel: 'silent',
          });
          return true;
        },
      },
    },
  });
}
