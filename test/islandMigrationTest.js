// Regression test: the exchange of individuals between islands must not break elitism.
// Run with: npm test   (it exits with a non-zero code if something fails)
//
// The exchange used to shuffle each island's population (except the last one's) while elitism takes the first individuals of the
// population as the best ones, and it wrote the immigrants over positions that were no longer the worst ones. So the best individual of
// an island could be lost at every exchange, the best score of a generation could go down, and every island received the same
// individuals (shared, not copied) from the last island.
var assert = require('assert');
var Genetical = require('../lib/genetical');

var GENES = 24;

function run(seed) {
    var generationsSeen = 0;
    var islandBest = [];
    var globalBest = -Infinity;
    var failures = [];

    var algorithm = new Genetical({
        populationSize: 40,
        populationFactory: function (length, size, generator, callback) {
            var bits = [];
            for (var i = 0; i < GENES; i++) bits.push(generator.random() < 0.5 ? 1 : 0);
            callback(null, {bits: bits});
        },
        // maximize the number of ones
        fitnessEvaluator: function (candidate, callback) {
            callback(null, candidate.bits.reduce(function (a, b) { return a + b; }, 0));
        },
        natural: true,
        terminationCondition: function (stats) { return stats.generation >= 30; },
        evolutionStrategy: [Genetical.CROSSOVER, Genetical.MUTATION],
        evolutionOptions: {
            crossover: function (a, b, points, generator, callback) {
                var cut = 1 + Math.floor(generator.random() * (GENES - 1));
                callback([
                    {bits: a.bits.slice(0, cut).concat(b.bits.slice(cut))},
                    {bits: b.bits.slice(0, cut).concat(a.bits.slice(cut))}
                ]);
            },
            // in place on purpose: an individual shared by two islands would then change in both
            mutate: function (candidate, probability, generator, callback) {
                for (var i = 0; i < GENES; i++) if (generator.random() < probability) candidate.bits[i] = 1 - candidate.bits[i];
                callback(candidate);
            },
            mutationProbability: 0.05
        },
        // exchanging in every generation makes the old behaviour show up at once
        islandOptions: {islands: 3, migration: 0.25, epoch: 1},
        elitism: 0.05,
        seed: seed
    });

    algorithm.on('stats updated', function (stats) {
        generationsSeen++;

        algorithm.islands.forEach(function (island, i) {
            var best = island.population[0].score;
            if (islandBest[i] !== undefined && best < islandBest[i]) {
                failures.push('generation ' + stats.generation + ': island ' + i + ' lost its best individual (' + islandBest[i] + ' -> ' + best + ')');
            }
            islandBest[i] = Math.max(islandBest[i] === undefined ? -Infinity : islandBest[i], best);
        });

        if (stats.bestScore < globalBest) {
            failures.push('generation ' + stats.generation + ': the best score went down (' + globalBest + ' -> ' + stats.bestScore + ')');
        }
        globalBest = Math.max(globalBest, stats.bestScore);

        var seen = new Set();
        algorithm.islands.forEach(function (island) {
            island.population.forEach(function (candidate) {
                if (seen.has(candidate)) failures.push('generation ' + stats.generation + ': the same individual is in two places');
                seen.add(candidate);
            });
        });
    });

    algorithm.on('error', function (err) { failures.push('error: ' + err); });

    return new Promise(function (resolve) {
        algorithm.solve(function () { resolve({generations: generationsSeen, failures: failures}); });
    });
}

(async function () {
    var all = [];
    for (var seed = 1; seed <= 5; seed++) {
        var result = await run(seed);
        assert(result.generations > 25, 'seed ' + seed + ': the run should last more than 25 generations, got ' + result.generations);
        result.failures.slice(0, 3).forEach(function (failure) { all.push('seed ' + seed + ' ' + failure); });
    }

    assert.strictEqual(all.length, 0, 'island migration broke elitism:\n  ' + all.join('\n  '));
    console.log('island migration keeps the elite: ok');
})().catch(function (err) {
    console.error(err.message || err);
    process.exit(1);
});
