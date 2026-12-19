// ***************************************************************************************
// |docname| - Define the `webpack configuration <https://webpack.js.org/configuration/>`_
// ***************************************************************************************
// .. toctree::
//  :caption: Related contents
//
//  webpack.index.js
//  webpack.server-index.js
//
// Includes
// ========
//
// Node
// ----
const path = require("path");

const CopyPlugin = require("copy-webpack-plugin");
const CompressionPlugin = require("compression-webpack-plugin");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const { DefinePlugin } = require("webpack");

// Globals
// =======
function definePluginDict(env) {
    return {
        // _`RAND_FUNC`: for testing, use a random function supplied by the test framework if it exists. Otherwise, use the seedable RNG.
        //
        // Implementation: pass webpack the ``--env test`` option (see the `env docs <https://webpack.js.org/api/cli/#environment-options>`_). Using the `DefinePlugin <https://webpack.js.org/plugins/define-plugin/>`_, select the appropriate random function.
        RAND_FUNC: env.test
            ? "(typeof rs_test_rand === 'undefined') ? Math.random : rs_test_rand"
            : "rand",
    };
}

module.exports = (env, argv) => {
    const is_dev_mode = argv.mode === "development";
    // ``env.builddir`` can be used to specify the output directory
    // Example: ``npm run build -- --env builddir=../mypretextbook/output/_static``

    const dest_path =
        env.builddir == undefined
            ? path.resolve(__dirname, "runestone/dist")
            : path.resolve(env.builddir);

    return [
        // Webpack configuration
        // =====================
        {
            name: "client",
            // Cache build results between builds in development mode, per the `docs <https://webpack.js.org/configuration/cache/>`__.
            cache: is_dev_mode
                ? {
                      type: "filesystem",
                  }
                : false,
            entry: {
                runestone: "./webpack.index.js",
            },
            // See `mode <https://webpack.js.org/configuration/mode/>`_ for the conditional statement below.
            devtool: is_dev_mode ? "inline-source-map" : "source-map",
            module: {
                rules: [
                    {
                        test: /\.less$/i,
                        use: [
                            MiniCssExtractPlugin.loader,
                            "css-loader",
                            "less-loader",
                        ],
                    },
                    {
                        test: /\.css$/i,
                        use: [MiniCssExtractPlugin.loader, "css-loader"],
                    },
                    {
                        test: /\.(png|jpe?g|gif|svg|eot|ttf|woff|woff2)$/i,
                        // For more information, see `Asset Modules <https://webpack.js.org/guides/asset-modules/>`_.
                        type: "asset",
                    },
                    {
                        test: /\.tsx?$/,
                        use: {
                            loader: "ts-loader",
                            options: { transpileOnly: true },
                        },
                        exclude: /node_modules/,
                    },
                ],
            },
            resolve: {
                extensions: [".ts", ".tsx", ".js"],
                fallback: {
                    // ``sql.js`` wants these in case it's running under node.js. They're not needed by JS in the browser.
                    crypto: false,
                    fs: false,
                    path: false,
                },
            },
            externals: {
                // Use the jQuery that Sphinx provides for jQuery.ui. See `externals <https://webpack.js.org/configuration/externals/>`_.
                jquery: "jQuery",
            },
            output: {
                path: dest_path,
                // _`Output file naming`: see the `caching guide <https://webpack.js.org/guides/caching/>`_. This provides a hash for dynamic imports as well, avoiding caching out-of-date JS. Putting the hash in a query parameter (such as ``[name].js?v=[contenthash]``) causes the compression plugin to not update zipped files.
                filename: function (pathData) {
                    if (is_dev_mode) {
                        if (
                            pathData.chunk.id.includes("vendors-node_modules_")
                        ) {
                            return "prefix-runtime-libs.bundle.js";
                        } else return "prefix-[name].bundle.js";
                    } else {
                        return "prefix-[name].[contenthash].bundle.js";
                    }
                },
                // Node 17.0 reports ``Error: error:0308010C:digital envelope routines::unsupported``. Per `SO <https://stackoverflow.com/a/69394785/16038919>`_, this error is produced by using an old, default hash that OpenSSL removed support for. The `webpack docs <https://webpack.js.org/configuration/output/#outputhashfunction>`__ say that ``xxhash64`` is a faster algorithm.
                hashFunction: "xxhash64",
                // Delete everything in the output directory on each build in production mode.
                // Do not do so in dev mode when building to an out
                clean: !is_dev_mode || env.builddir === undefined,
                chunkFilename: is_dev_mode
                    ? "[id].js"
                    : "[id].[contenthash].js",
            },
            // See the `SplitChunksPlugin docs <https://webpack.js.org/guides/code-splitting/#splitchunksplugin>`_.
            optimization: {
                moduleIds: "deterministic",
                // Collect all the webpack import runtime into a single file, which is named ``runtime.bundle.js``. This must be statically imported by all pages containing Runestone components.
                runtimeChunk: "single",
                splitChunks: {
                    chunks: "all",
                },
                // CSS for production was copied from `Minimizing For Production <https://webpack.js.org/plugins/mini-css-extract-plugin/#minimizing-for-production>`_.
                minimizer: [
                    // For webpack@5 you can use the ``...`` syntax to extend existing minimizers (i.e. ``terser-webpack-plugin``), uncomment the next line.
                    `...`,
                    new CssMinimizerPlugin(),
                ],
            },
            plugins: [
                // _`webpack_static_imports`: Instead of HTML, produce a list of static imports as JSON. Sphinx will then read this file and inject these imports when creating each page.
                new HtmlWebpackPlugin({
                    filename: "webpack_static_imports.json",
                    // Don't prepend the ``<head>`` tag and data to the output.
                    inject: false,
                    // The template to create JSON.
                    templateContent: ({ htmlWebpackPlugin }) =>
                        JSON.stringify({
                            js: htmlWebpackPlugin.files.js,
                            css: htmlWebpackPlugin.files.css,
                        }),
                }),
                new CopyPlugin({
                    patterns: [
                        {
                            // sql.js support: this wasm file will be fetched dynamically when we initialize sql.js. It is important that we do not change its name, and that it is in the same folder as the js.
                            from: "node_modules/sql.js/dist/sql-wasm.wasm",
                            to: ".",
                        },
                    ],
                }),
                new DefinePlugin(definePluginDict(env)),
                new MiniCssExtractPlugin({
                    // See `output file naming`_.
                    filename: function (pathData) {
                        if (is_dev_mode) {
                            if (
                                pathData.chunk.id.includes(
                                    "vendors-node_modules_",
                                )
                            ) {
                                return "prefix-runtime-libs.css";
                            } else return "prefix-[name].css";
                        } else {
                            return "prefix-[name].[contenthash].css";
                        }
                    },
                    chunkFilename: is_dev_mode
                        ? "prefix-[id].css"
                        : "prefix-[id].[contenthash].css",
                }),
                // Copied from the `webpack docs <https://webpack.js.org/plugins/compression-webpack-plugin>`_. This creates ``.gz`` versions of all files. The webserver in use needs to be configured to send this instead of the uncompressed versions.
                new CompressionPlugin({
                    //don't both compressing in dev mode
                    test: is_dev_mode ? /^$/ : undefined,
                }),
            ],
        },

        // Server-side
        // -----------
        // Config for server-side code.
        {
            name: "server",
            // See `mode <https://webpack.js.org/configuration/mode/>`_ for the conditional statement below.
            devtool:
                argv.mode === "development"
                    ? "inline-source-map"
                    : "source-map",
            entry: {
                server_side: "./webpack.server-index.js",
            },
            module: {
                rules: [
                    {
                        // Use Babel to transpile to ECMAScript 5.1, since the server-side engine supports that.
                        //
                        // Only run ``.js`` files through Babel
                        test: /\.m?js$/,
                        use: {
                            loader: "babel-loader",
                            options: {
                                presets: ["@babel/preset-env"],
                            },
                        },
                    },
                ],
            },
            output: {
                // Expose the library as a variable.
                library: {
                    name: "serverSide",
                    type: "var",
                },
                path: path.resolve(__dirname, "runestone/dist"),
                // Delete everything in the output directory on each build. Putting these here (in the server-side build) works, while putting it in the client-side build causes it to delete the output from the server-side build.
                clean: true,
            },
            plugins: [new DefinePlugin(definePluginDict(env))],
            resolve: {
                // EJS tries to import these.
                fallback: {
                    fs: false,
                    path: false,
                },
            },
            // The server-side JS engine supports ECMAScript 5.1. See `target <https://webpack.js.org/configuration/target/>`_.
            target: ["es5", "web"],
        },

        // Code highlighter
        // ----------------
        // The code highlighter on its own, for pages that color code without loading Runestone, such as slideshows; see ``runestone/codehighlight/js/standalone.js``. Its file name has no hash, so a page can name it without reading ``webpack_static_imports.json``; the Runestone version in its URL keeps caches current. Its language chunks have their own names and runtime, so they never mix with the client's.
        {
            name: "code-highlight",
            // Build after the configs above, which empty the output directory.
            dependencies: ["client", "server"],
            cache: is_dev_mode
                ? {
                      type: "filesystem",
                  }
                : false,
            entry: {
                "code-highlight": "./runestone/codehighlight/js/standalone.js",
            },
            devtool: is_dev_mode ? "inline-source-map" : "source-map",
            output: {
                path: dest_path,
                filename: "prefix-code-highlight.js",
                chunkFilename: is_dev_mode
                    ? "code-highlight-[id].js"
                    : "code-highlight-[id].[contenthash].js",
                // Find the chunks beside the script, wherever it is served.
                publicPath: "auto",
                uniqueName: "runestoneCodeHighlight",
                hashFunction: "xxhash64",
                clean: false,
            },
            optimization: {
                moduleIds: "deterministic",
            },
            plugins: [
                new CompressionPlugin({
                    test: is_dev_mode ? /^$/ : undefined,
                }),
            ],
        },
    ];
};
