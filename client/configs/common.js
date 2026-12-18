const { resolve } = require("path");
const TsconfigPathsPlugin = require("tsconfig-paths-webpack-plugin");

const HtmlWebpackPlugin = require("html-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const MonacoWebpackPlugin = require("monaco-editor-webpack-plugin");
const path = require("path");
const webpack = require("webpack");
const APP_DIR = path.resolve(__dirname, "../src");
const MONACO_DIR = path.resolve(__dirname, "../node_modules/monaco-editor");
const PDFJS_DIR = path.resolve(__dirname, "../node_modules/pdfjs-dist");

const CopyWebpackPlugin = require("copy-webpack-plugin");
const cMapsDir = path.join(PDFJS_DIR, "cmaps");

const { SaveMdiIcons } = require("../setup-icons");
const PRODUCTION = process.env.NODE_ENV === "production";

const getLoader = () => {
  const babelOptions = {
    babelrc: false,
    configFile: false,
    presets: [
      [
        "@babel/env",
        {
          targets: {
            esmodules: true,
          },
          modules: false,
          bugfixes: true,
        },
      ],
      "@babel/preset-react",
      "@babel/preset-typescript",
      ...(PRODUCTION ?
        [
          [
            "minify",
            {
              builtIns: false,
              evaluate: false,
              mangle: false,
            },
          ],
        ]
      : []),
    ],
  };

  const babel = {
    test: PRODUCTION ? /\.jsx?$/ : [/\.jsx?$/, /\.tsx?$/],
    use: {
      loader: "babel-loader",
      options: babelOptions,
    },
    exclude: /node_modules/,
  };

  if (!PRODUCTION) return [babel];

  return [
    babel,
    {
      test: /\.tsx?$/,
      loader: "ts-loader",
      exclude: /node_modules/,
      options: {
        compilerOptions: { sourceMap: true },
        projectReferences: true,
        transpileOnly: true,
      },
    },
  ];
};

/** Added m?js rules to ensure deck.gl community works. 
 *  Error: failed to resolve only because it was resolved as fully specified (probably because the origin is strict EcmaScript Module, 
 * e. g. a module with javascript mimetype, a '*.mjs' file, or a '*.js' file where the package.json contains '"type": "module"'). 
 * 
  {
    test: /\.m?js/,
    type: "javascript/auto",
  },
  {
    test: /\.m?js/,
    resolve: {
      fullySpecified: false,
    },
  },
  {
    // webpackl 4 fix for broken turf module: https://github.com/uber/@deck.gl-community/editable-layers/issues/64
    test: /\.mjs$/,
    include: /node_modules/,
    type: 'javascript/auto'
  },

*/

let compiled = false;
let timeout;
const debouncedProgressHandler = (percentage, message, ...args) => {
  if (compiled) {
    return;
  }
  clearTimeout(timeout);

  timeout = setTimeout(() => {
    console.log(percentage.toFixed(1), message, ...args);
  }, 200);
  compiled = compiled || percentage === 1;
};

module.exports = {
  target: ["web", "es2020"],
  cache: {
    type: "filesystem",
    cacheDirectory: resolve(__dirname, "../../.cache/webpack"),
    buildDependencies: {
      config: [
        __filename,
        resolve(__dirname, "dev.js"),
        resolve(__dirname, "prod.js"),
        resolve(__dirname, "../tsconfig.json"),
        resolve(__dirname, "../package-lock.json"),
        resolve(__dirname, "../../package-lock.json"),
      ],
    },
  },
  resolve: {
    extensions: [".ts", ".tsx", ".js", ".jsx"],
    plugins: [new TsconfigPathsPlugin({/* options: see below */})],
  },
  context: resolve(__dirname, "../src"),
  module: {
    rules: [
      {
        test: /\.css$/,
        include: APP_DIR,
        exclude: /\.module\.css$/,
        use: [
          {
            loader: MiniCssExtractPlugin.loader,
            options: { publicPath: "../../" },
          },
          {
            loader: "css-loader",
            options: { importLoaders: 1, sourceMap: false },
          },
          { loader: "postcss-loader" },
        ],
      },
      {
        test: /\.ttf$/,
        include: MONACO_DIR,
        type: "asset/resource",
      },
      {
        test: /\.woff2?$/i,
        type: "asset/resource",
        include: MONACO_DIR,
        dependency: { not: ["url"] },
      },
      {
        test: /\.(scss|sass)$/,
        include: APP_DIR,
        use: ["style-loader", "css-loader", "sass-loader", "postcss-loader"],
      },
      {
        test: /\.css$/,
        include: [MONACO_DIR, PDFJS_DIR],
        use: [
          "style-loader",
          { loader: "css-loader", options: { sourceMap: false } },
        ],
      },
      ...getLoader(),
      {
        test: /\.(jpe?g|png|gif|svg)$/i,
        type: "asset/resource",
        generator: {
          filename: "img/[contenthash][ext][query]",
        },
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: "index.html.ejs",
      v: require("../../package.json")?.version,
    }),
    new MiniCssExtractPlugin({
      filename: "static/css/[name].[contenthash:8].css",
      chunkFilename: "static/css/[name].[contenthash:8].chunk.css",
    }),
    new MonacoWebpackPlugin({
      languages: [
        "typescript",
        "javascript",
        "sql",
        "pgsql",
        "json",
        /** Used by DockerSandboxCreateContainer */
        "dockerfile",
        "python",
      ],
    }),
    new webpack.ProgressPlugin({
      activeModules: true,
      entries: true,
      handler: debouncedProgressHandler,
      modules: true,
      modulesCount: 5000,
      profile: false,
      dependencies: true,
      dependenciesCount: 10000,
      percentBy: null,
    }),
    new SaveMdiIcons(),
    new CopyWebpackPlugin({
      patterns: [
        {
          from: cMapsDir,
          to: "cmaps/",
        },
        /* Needed to load MVT tiles after client dependencies are removed. */
        {
          from: path.resolve(
            __dirname,
            "../node_modules/@loaders.gl/mvt/dist/mvt-worker.js",
          ),
          to: "mvt-worker.js",
        },
      ],
    }),
    // new (require("webpack-bundle-analyzer").BundleAnalyzerPlugin)(),
  ],
  output: {
    /* Clean the output directory before emit. */
    clean: true,
  },
  performance: {
    hints: false,
  },
};
