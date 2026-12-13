const fs = require("node:fs/promises");
const path = require("node:path");

const {
  AndroidConfig,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
} = require("expo/config-plugins");

const GRADLE_VERSION = "9.4.1";
const GRADLE_DISTRIBUTION_SHA256 = "2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb";

module.exports = function withGradleWrapper(config) {
  // 增量 prebuild 会保留旧的 gradle.properties，补上当前 Expo 模板中的 AGP 9 兼容设置。
  const withAgpProperties = withGradleProperties(config, (modConfig) => {
    const { updateAndroidBuildProperty } = AndroidConfig.BuildProperties;
    updateAndroidBuildProperty(modConfig.modResults, "android.builtInKotlin", "false");
    updateAndroidBuildProperty(modConfig.modResults, "android.newDsl", "false");
    return modConfig;
  });

  const withAgpBuildGradle = withAppBuildGradle(withAgpProperties, (modConfig) => {
    // 旧模板的默认 ProGuard 文件在 AGP 9 中已移除。
    modConfig.modResults.contents = modConfig.modResults.contents.replace(
      /(getDefaultProguardFile\(\s*)(["'])proguard-android\.txt\2/g,
      "$1$2proguard-android-optimize.txt$2",
    );
    return modConfig;
  });

  return withDangerousMod(withAgpBuildGradle, [
    "android",
    async (modConfig) => {
      const wrapperPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        "gradle",
        "wrapper",
        "gradle-wrapper.properties",
      );
      const properties = await fs.readFile(wrapperPath, "utf8");
      const distributionUrl = /^distributionUrl=.*$/m;
      if (!distributionUrl.test(properties)) {
        throw new Error(`未找到 Gradle Wrapper 的 distributionUrl：${wrapperPath}`);
      }

      const lineEnding = properties.includes("\r\n") ? "\r\n" : "\n";
      const updated = properties
        .replace(/^distributionSha256Sum=.*\r?\n?/m, "")
        .replace(
          distributionUrl,
          `distributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip` +
            `${lineEnding}distributionSha256Sum=${GRADLE_DISTRIBUTION_SHA256}`,
        );
      if (updated !== properties) {
        await fs.writeFile(wrapperPath, updated);
      }
      return modConfig;
    },
  ]);
};
