const transformation_1_20 = require("./transform/versions/transformation_1_20.js");
const transformation_1_21_4 = require("./transform/versions/transformation_1_21_4.js");

// Browser-safe registry: only the upgrader profiles are imported here.
const upgraderVersions = {
    "1.20.4": {
        id: "1.20.4",
        label: "1.20.4 -> 1.21",
        transformCommand: transformation_1_20.transformCommand,
        transformJSON: transformation_1_20.transformJSON
    },
    "1.21.4": {
        id: "1.21.4",
        label: "1.21.4 -> 1.21.5",
        transformCommand: transformation_1_21_4.transformCommand,
        transformJSON: transformation_1_21_4.transformJSON
    }
};

const defaultUpgraderVersion = "1.20.4";

module.exports = { upgraderVersions, defaultUpgraderVersion };
