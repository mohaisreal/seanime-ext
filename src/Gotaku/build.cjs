const esbuild = require('esbuild')
const fs = require('fs')
esbuild.buildSync({ entryPoints: [__dirname + '/provider.ts'], bundle: true, format: 'iife', globalName: '__gotaku', target: 'es2020', platform: 'neutral', outfile: __dirname + '/main.ts', legalComments: 'eof' })
fs.appendFileSync(__dirname + '/main.ts', '\nvar Provider = __gotaku.Provider;\n')
