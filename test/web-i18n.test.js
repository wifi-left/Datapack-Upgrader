const test = require("node:test");
const assert = require("node:assert/strict");
const { dictionary, t, detectLanguage, normalizeLanguage } = require("../src/web/i18n.js");

test("t returns English and Chinese strings", () => {
    assert.equal(t("tab.upgrade", "en"), "Upgrade");
    assert.equal(t("tab.upgrade", "zh"), "升级");
    assert.equal(t("allYouNeedIsLove", "en"), "allYouNeedIsLove");
});

test("t falls back to English before the key", () => {
    dictionary.en["test.onlyEnglish"] = "Only English";
    try {
        assert.equal(t("test.onlyEnglish", "zh"), "Only English");
    } finally {
        delete dictionary.en["test.onlyEnglish"];
    }
    assert.equal(t("test.missing", "zh"), "test.missing");
});

test("t interpolates message parameters", () => {
    assert.match(t("upgrade.unknownProfile", "en", { id: "9.9" }), /9\.9/);
    assert.match(t("upgrade.unknownProfile", "zh", { id: "9.9" }), /9\.9/);
});

test("normalizeLanguage defaults to English", () => {
    assert.equal(normalizeLanguage("zh-CN"), "en");
    assert.equal(normalizeLanguage("zh"), "zh");
    assert.equal(normalizeLanguage(undefined), "en");
});

test("detectLanguage prefers localStorage, then navigator", () => {
    const localStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    try {
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: { getItem: () => "zh", setItem() {} }
        });
        assert.equal(detectLanguage(), "zh");

        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: { getItem: () => null, setItem() {} }
        });
        Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: { language: "zh-CN" }
        });
        assert.equal(detectLanguage(), "zh");

        Object.defineProperty(globalThis, "navigator", {
            configurable: true,
            value: { language: "fr-FR" }
        });
        assert.equal(detectLanguage(), "en");
    } finally {
        if (localStorageDescriptor) Object.defineProperty(globalThis, "localStorage", localStorageDescriptor);
        else delete globalThis.localStorage;
        if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
        else delete globalThis.navigator;
    }
});
