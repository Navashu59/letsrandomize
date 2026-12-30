(function () {
  'use strict';

  var slug = window.location.pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop();
  var button = document.getElementById('generate-btn');
  var resultDisplay = document.getElementById('result-display');
  var resultContent = document.getElementById('result-content');
  var shareButton = document.getElementById('share-btn');
  var data = window.GeneratorData || {};
  var deck = [];
  var DEFAULT_DECISION_OPTIONS = 'Coffee\nTea\nWater';
  var DECISION_SHARE_URL = 'https://letsrandomize.org/tools/random-decision-maker/';
  var DECISION_STATUS_DELAY = 150;
  var DECISION_DUPLICATE_LIMIT = 5000;
  var lastDecisionResult = '';
  var originalDecisionList = null;
  var decisionStatusTimer = null;
  var QUESTION_PAGE_URL = 'https://letsrandomize.org/tools/random-question-generator/';
  var questionDeck = [];
  var questionDeckCategory = null;
  var lastQuestionValues = [];
  var pairNouns = [
    'anchor', 'apple', 'arch', 'balloon', 'beacon', 'bell', 'bench', 'bicycle', 'book', 'bottle',
    'box', 'bridge', 'cabin', 'camera', 'candle', 'castle', 'chair', 'clock', 'cloud', 'compass',
    'door', 'engine', 'feather', 'field', 'flag', 'forest', 'garden', 'gate', 'harbor', 'island',
    'key', 'kite', 'ladder', 'lamp', 'letter', 'library', 'map', 'mirror', 'mountain', 'notebook',
    'ocean', 'path', 'pencil', 'planet', 'river', 'robot', 'room', 'signal', 'star', 'station',
    'stone', 'storm', 'street', 'table', 'tower', 'train', 'tree', 'umbrella', 'window', 'workshop'
  ];

  if (!button || !resultDisplay || !resultContent || !window.RandomEngine || !window.App) return;

  if (slug === 'never-have-i-ever-generator') {
    window.LetsRandomizeNeverHaveIEverShared = true;
  }

  function field(id, label, control) {
    var wrapper = document.createElement('div');
    wrapper.className = 'option-group';
    wrapper.innerHTML = '<label for="' + id + '">' + label + '</label>' + control;
    return wrapper;
  }

  function addOptions(fields) {
    var wrapper = document.createElement('div');
    wrapper.className = 'generator-options';
    fields.forEach(function (item) { wrapper.appendChild(item); });
    button.parentNode.insertBefore(wrapper, button);
  }

  function selectField(id, label, options) {
    return field(id, label, '<select id="' + id + '">' + options.map(function (item) {
      return '<option value="' + item[0] + '">' + item[1] + '</option>';
    }).join('') + '</select>');
  }

  function numberField(max) {
    return field('result-count', 'How many?', '<input id="result-count" type="number" min="1" max="' + max + '" value="1">');
  }

  function checkboxField(id, label, checked) {
    return field(id, '', '<label class="checkbox-label"><input id="' + id + '" type="checkbox"' + (checked ? ' checked' : '') + '> ' + label + '</label>');
  }

  function setupControls() {
    if (slug === 'random-question-generator') {
      addOptions([
        selectField('prompt-category', 'Category', [['all','All categories'],['general','Conversation'],['fun','Fun'],['deep','Thoughtful'],['kids','Kids'],['work','Work'],['writing','Writing Prompts']]),
        selectField('question-count', 'How many?', [['1','1'],['3','3'],['5','5'],['10','10']])
      ]);
      var noRepeat = checkboxField('question-no-repeat', 'No-repeat deck', true);
      button.parentNode.insertBefore(noRepeat, button);
      var notice = document.createElement('p');
      notice.id = 'deck-notice';
      notice.className = 'generator-status';
      notice.hidden = true;
      notice.setAttribute('aria-live', 'polite');
      button.parentNode.insertBefore(notice, button.nextSibling);
      document.getElementById('prompt-category').addEventListener('change', resetQuestionDeck);
      document.getElementById('question-no-repeat').addEventListener('change', resetQuestionDeck);
      syncQuestionCopyLabel();
    } else if (slug === 'would-you-rather-generator') {
      addOptions([selectField('prompt-category', 'Category', [['all','All categories'],['general','General'],['funny','Funny'],['kids','Kids'],['thoughtful','Thoughtful']])]);
    } else if (slug === 'never-have-i-ever-generator') {
      addOptions([selectField('prompt-category', 'Category', [['all','All categories'],['general','General'],['funny','Funny'],['travel','Travel'],['skills','Skills']])]);
    } else if (slug === 'truth-or-dare-generator') {
      addOptions([
        selectField('truth-mode', 'Prompt type', [['mixed','Truth or Dare'],['truth','Truth only'],['dare','Dare only']]),
        selectField('prompt-category', 'Group', [['all','All groups'],['general','General'],['friends','Friends'],['family','Family']])
      ]);
    } else if (slug === 'random-noun-generator') {
      addOptions([numberField(10), checkboxField('unique-results', 'No repeats in this set', true)]);
    } else if (slug === 'random-adjective-generator') {
      addOptions([
        numberField(10),
        selectField('adjective-mode', 'Output', [['adjective','Adjectives'],['pair','Adjective + noun']]),
        checkboxField('unique-results', 'No repeats in this set', true)
      ]);
    } else if (slug === 'random-card-picker') {
      addOptions([
        numberField(13),
        checkboxField('card-replacement', 'Return cards to the deck', false),
        checkboxField('include-jokers', 'Include two jokers', false)
      ]);
      var status = document.createElement('p');
      status.id = 'deck-status';
      status.className = 'generator-status';
      status.setAttribute('aria-live', 'polite');
      button.parentNode.insertBefore(status, button.nextSibling);
      var reset = document.createElement('button');
      reset.id = 'reset-deck';
      reset.className = 'btn btn-secondary btn-block';
      reset.type = 'button';
      reset.textContent = 'Reset Deck';
      button.parentNode.insertBefore(reset, status.nextSibling);
      reset.addEventListener('click', resetDeck);
      document.getElementById('include-jokers').addEventListener('change', resetDeck);
      resetDeck();
      var presets = document.createElement('div');
      presets.className = 'card-presets';
      presets.setAttribute('role', 'group');
      presets.setAttribute('aria-label', 'Hand size');
      [['1', '1 Card'], ['2', '2 Blackjack'], ['5', '5 Poker']].forEach(function (item) {
        var preset = document.createElement('button');
        preset.type = 'button';
        preset.className = 'btn btn-secondary btn-sm card-preset';
        preset.setAttribute('data-card-count', item[0]);
        preset.setAttribute('aria-pressed', 'false');
        preset.textContent = item[1];
        preset.addEventListener('click', function () {
          document.getElementById('result-count').value = item[0];
          syncCardPresets();
        });
        presets.appendChild(preset);
      });
      var options = button.parentNode.querySelector('.generator-options');
      if (options) options.insertBefore(presets, options.firstChild);
      document.getElementById('result-count').addEventListener('input', syncCardPresets);
      syncCardPresets();
      document.addEventListener('keydown', function (event) {
        if (event.repeat) return;
        if (event.key !== ' ' && event.code !== 'Space') return;
        var target = event.target;
        if (!target || !target.tagName) return;
        var tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || target.isContentEditable) return;
        if (target.closest && target.closest('a, button, input, textarea, select, summary')) return;
        var toolCard = button.closest('.generator-card') || button;
        var rect = toolCard.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
        event.preventDefault();
        generate();
      });
    } else if (slug === 'random-decision-maker') {
      setupDecisionMaker();
    }
  }

  function decisionOptionsFromText(text) {
    return String(text || '').split(/\r?\n/).map(function (value) { return value.trim(); }).filter(Boolean);
  }

  function formatDecisionCount(count) {
    return count.toLocaleString('en-US');
  }

  function buildDecisionStatus(options) {
    var count = options.length;
    var noun = count === 1 ? ' option' : ' options';
    if (count > DECISION_DUPLICATE_LIMIT) {
      return formatDecisionCount(count) + noun + ' — duplicate breakdown paused for large lists';
    }
    if (count === 0) return '0 options ready';
    var freq = new Map();
    var order = [];
    for (var i = 0; i < options.length; i++) {
      var option = options[i];
      if (!freq.has(option)) {
        freq.set(option, 0);
        order.push(option);
      }
      freq.set(option, freq.get(option) + 1);
    }
    var extras = count - order.length;
    if (extras <= 0) return formatDecisionCount(count) + noun + ' ready';
    var parts = [];
    for (var j = 0; j < order.length; j++) {
      var name = order[j];
      if (freq.get(name) > 1) parts.push('"' + name + '" has a ' + freq.get(name) + '/' + count + ' chance');
    }
    return formatDecisionCount(count) + ' options · ' + extras + (extras === 1 ? ' duplicate' : ' duplicates') + ' (' + parts.join(', ') + ')';
  }

  function updateDecisionStatus(immediate) {
    var status = document.getElementById('decision-status');
    var input = document.getElementById('decision-options');
    if (!status || !input) return;
    if (decisionStatusTimer) {
      clearTimeout(decisionStatusTimer);
      decisionStatusTimer = null;
    }
    var apply = function () {
      status.textContent = buildDecisionStatus(decisionOptionsFromText(input.value));
    };
    if (immediate) apply();
    else decisionStatusTimer = setTimeout(apply, DECISION_STATUS_DELAY);
  }

  function setDecisionRemoveEnabled(enabled) {
    var removeBtn = document.getElementById('decision-remove-btn');
    if (!removeBtn) return;
    removeBtn.disabled = !enabled;
  }

  function setDecisionRestoreVisible(visible) {
    var restoreBtn = document.getElementById('decision-restore-btn');
    if (!restoreBtn) return;
    restoreBtn.hidden = !visible;
  }

  function showDecisionElim(visible) {
    var elim = document.getElementById('decision-elim');
    if (!elim) return;
    elim.hidden = !visible;
  }

  function afterDecisionPick(value) {
    lastDecisionResult = value;
    showDecisionElim(true);
    var remaining = decisionOptionsFromText(document.getElementById('decision-options').value);
    setDecisionRemoveEnabled(remaining.length >= 2);
    setDecisionRestoreVisible(originalDecisionList !== null);
  }

  function showFinalDecision(option) {
    lastDecisionResult = option;
    resultContent.textContent = 'Final choice: ' + option;
    resultDisplay.style.display = '';
    showDecisionElim(true);
    setDecisionRemoveEnabled(false);
    setDecisionRestoreVisible(originalDecisionList !== null);
  }

  function removeOneDecisionOption(text, picked) {
    var lines = String(text || '').split(/\r?\n/);
    var removed = false;
    var kept = [];
    for (var i = 0; i < lines.length; i++) {
      if (!removed && lines[i].trim() === picked) {
        removed = true;
        continue;
      }
      kept.push(lines[i]);
    }
    return { text: kept.join('\n'), removed: removed };
  }

  function removeDecisionAndPickAgain() {
    var input = document.getElementById('decision-options');
    if (!input || !lastDecisionResult) return;
    var current = decisionOptionsFromText(input.value);
    if (current.length < 2) return;
    if (originalDecisionList === null) originalDecisionList = input.value;
    var next = removeOneDecisionOption(input.value, lastDecisionResult);
    if (!next.removed) {
      App.showToast('That option is no longer in the list.', 'error');
      return;
    }
    input.value = next.text;
    updateDecisionStatus(true);
    setDecisionRestoreVisible(true);
    var remaining = decisionOptionsFromText(input.value);
    if (remaining.length === 1) {
      showFinalDecision(remaining[0]);
      return;
    }
    if (remaining.length >= 2) generate();
  }

  function resetDecisionRoundUi() {
    lastDecisionResult = '';
    originalDecisionList = null;
    resultDisplay.style.display = 'none';
    resultContent.textContent = '';
    showDecisionElim(false);
    setDecisionRemoveEnabled(false);
    setDecisionRestoreVisible(false);
  }

  function restoreOriginalDecisionList() {
    var input = document.getElementById('decision-options');
    if (!input || originalDecisionList === null) return;
    input.value = originalDecisionList;
    originalDecisionList = null;
    lastDecisionResult = '';
    updateDecisionStatus(true);
    setDecisionRestoreVisible(false);
    setDecisionRemoveEnabled(false);
    showDecisionElim(false);
    resultDisplay.style.display = 'none';
    resultContent.textContent = '';
  }

  function shareDecisionResult() {
    var result = lastDecisionResult;
    var displayed = currentResultText();
    var isFinal = /^Final choice:\s*/.test(displayed);
    if (!result) {
      result = displayed.replace(/^Final choice:\s*/, '');
    }
    if (!result) return;
    var text = isFinal ? ('Final choice: ' + result) : ('Decision: ' + result);
    if (typeof navigator.share === 'function') {
      navigator.share({
        text: text,
        url: DECISION_SHARE_URL
      }).catch(function () {});
      return;
    }
    App.copyToClipboard(text + ' — ' + DECISION_SHARE_URL, shareButton);
  }

  function setupDecisionMaker() {
    var input = document.createElement('div');
    input.className = 'option-group';
    input.innerHTML = '<label for="decision-options">Options, one per line</label><textarea id="decision-options" rows="6" placeholder="Coffee&#10;Tea&#10;Water">' + DEFAULT_DECISION_OPTIONS + '</textarea><p class="field-help">Blank lines are ignored. Repeat a line to give that option a higher chance.</p><p class="field-help decision-status" id="decision-status" aria-live="polite"></p><button type="button" class="btn btn-secondary" id="decision-clear-btn">Clear options</button>';
    button.parentNode.insertBefore(input, button);
    button.textContent = 'Choose an Option';

    var elim = document.createElement('div');
    elim.className = 'decision-elim';
    elim.id = 'decision-elim';
    elim.hidden = true;
    elim.innerHTML = '<p class="decision-elim-note">Remove this and pick again edits the option list above. Recent Results stays read-only.</p><div class="decision-elim-actions"><button type="button" class="btn btn-secondary" id="decision-remove-btn">Remove this and pick again</button><button type="button" class="btn btn-secondary" id="decision-restore-btn" hidden>Restore original list</button></div>';
    resultDisplay.appendChild(elim);

    var textarea = document.getElementById('decision-options');
    textarea.addEventListener('focus', function () {
      if (textarea.value === DEFAULT_DECISION_OPTIONS) textarea.select();
    });
    textarea.addEventListener('mouseup', function (event) {
      if (textarea.value === DEFAULT_DECISION_OPTIONS && textarea.selectionStart === 0 && textarea.selectionEnd === textarea.value.length) {
        event.preventDefault();
      }
    });
    textarea.addEventListener('input', function () {
      updateDecisionStatus(false);
      resetDecisionRoundUi();
    });
    document.getElementById('decision-clear-btn').addEventListener('click', function () {
      textarea.value = '';
      updateDecisionStatus(true);
      resetDecisionRoundUi();
      textarea.focus();
    });
    document.getElementById('decision-remove-btn').addEventListener('click', removeDecisionAndPickAgain);
    document.getElementById('decision-restore-btn').addEventListener('click', restoreOriginalDecisionList);
    updateDecisionStatus(true);
  }

  function syncCardPresets() {
    var input = document.getElementById('result-count');
    if (!input) return;
    document.querySelectorAll('.card-preset').forEach(function (preset) {
      var on = preset.getAttribute('data-card-count') === String(input.value);
      preset.classList.toggle('is-active', on);
      preset.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function requestedCardCount() {
    var raw = document.getElementById('result-count').value.trim();
    if (!/^\d+$/.test(raw)) return null;
    var count = Number(raw);
    if (count < 1 || count > 13) return null;
    return count;
  }

  function allCards() {
    var cards = [];
    ['Hearts','Diamonds','Clubs','Spades'].forEach(function (suit) {
      ['Ace','2','3','4','5','6','7','8','9','10','Jack','Queen','King'].forEach(function (rank) { cards.push(rank + ' of ' + suit); });
    });
    if (document.getElementById('include-jokers') && document.getElementById('include-jokers').checked) cards.push('Red Joker', 'Black Joker');
    return cards;
  }

  function resetDeck() {
    deck = RandomEngine.randomShuffle(allCards());
    updateDeckStatus();
  }

  function updateDeckStatus() {
    var status = document.getElementById('deck-status');
    if (status) status.textContent = deck.length + ' cards remaining in this deck.';
  }

  function promptPool(key) {
    var source = data[key] || {};
    var category = document.getElementById('prompt-category').value;
    if (key === 'truthOrDare') {
      var groups = category === 'all' ? Object.keys(source) : [category];
      var mode = document.getElementById('truth-mode').value;
      return groups.flatMap(function (group) {
        if (mode === 'mixed') return source[group].truth.concat(source[group].dare);
        return source[group][mode];
      });
    }
    return category === 'all' ? Object.values(source).flat() : source[category];
  }

  function pickMany(pool, count, unique) {
    if (unique) return RandomEngine.randomShuffle(pool).slice(0, Math.min(count, pool.length));
    return Array.from({ length: count }, function () { return RandomEngine.randomPick(pool); });
  }

  function questionPoolForCategory(category) {
    var source = data.questions || {};
    if (category === 'all') {
      return Object.keys(source).reduce(function (acc, key) {
        return acc.concat(source[key] || []);
      }, []);
    }
    return (source[category] || []).slice();
  }

  function hideDeckNotice() {
    var notice = document.getElementById('deck-notice');
    if (!notice) return;
    notice.hidden = true;
    notice.textContent = '';
  }

  function showDeckNotice(poolSize) {
    var notice = document.getElementById('deck-notice');
    if (!notice) return;
    notice.hidden = false;
    notice.textContent = 'All ' + poolSize + ' questions shown — deck reshuffled';
  }

  function resetQuestionDeck() {
    questionDeck = [];
    questionDeckCategory = null;
    hideDeckNotice();
  }

  function requestedQuestionCount() {
    var raw = document.getElementById('question-count');
    var count = raw ? Number(raw.value) : 1;
    if (count === 1 || count === 3 || count === 5 || count === 10) return count;
    return 1;
  }

  function noRepeatQuestions() {
    var box = document.getElementById('question-no-repeat');
    return !box || box.checked;
  }

  function drawQuestionBatch(count) {
    var category = document.getElementById('prompt-category').value;
    var pool = questionPoolForCategory(category);
    if (!pool.length) return [];
    var drawCount = Math.min(count, pool.length);
    if (!noRepeatQuestions()) {
      hideDeckNotice();
      return pickMany(pool, drawCount, true);
    }
    if (questionDeckCategory !== category) {
      questionDeck = RandomEngine.randomShuffle(pool.slice());
      questionDeckCategory = category;
    }
    var drawn = [];
    var used = {};
    var reshuffled = false;
    while (drawn.length < drawCount) {
      if (!questionDeck.length) {
        var shuffled = RandomEngine.randomShuffle(pool.slice());
        var deferred = [];
        var eligible = [];
        shuffled.forEach(function (item) {
          if (used[item]) deferred.push(item);
          else eligible.push(item);
        });
        questionDeck = deferred.concat(eligible);
        reshuffled = true;
      }
      var next = questionDeck.pop();
      if (!next || used[next]) continue;
      used[next] = true;
      drawn.push(next);
    }
    if (reshuffled) showDeckNotice(pool.length);
    else hideDeckNotice();
    return drawn;
  }

  function formatQuestionResults(values) {
    if (!values || !values.length) return '';
    if (values.length === 1) return values[0];
    return values.map(function (value, index) {
      return (index + 1) + '. ' + value;
    }).join('\n');
  }

  function historyQuestionResults(values) {
    if (!values || !values.length) return '';
    if (values.length === 1) return values[0];
    return values.map(function (value, index) {
      return (index + 1) + '. ' + value;
    }).join(' · ');
  }

  function syncQuestionCopyLabel() {
    var copyBtn = document.getElementById('copy-btn');
    if (!copyBtn) return;
    copyBtn.textContent = lastQuestionValues.length > 1 ? 'Copy All' : 'Copy';
  }

  function copyQuestionText(text, btn, onDone) {
    return App.copyToClipboard(text, btn, onDone);
  }

  function copyQuestionShareFallback(text, btn) {
    var payload = text + '\n' + QUESTION_PAGE_URL;
    function finish(ok) {
      if (!ok) return;
      App.showToast('Question & link copied!');
      if (btn) {
        var orig = btn.textContent;
        btn.textContent = 'Question & link copied!';
        btn.classList.add('copied');
        setTimeout(function () {
          btn.textContent = orig;
          btn.classList.remove('copied');
        }, 1500);
      }
      App.trackEvent('copy_result_clicked', {
        tool_name: 'random_question_generator',
        copy_target: 'question-share'
      });
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(payload).then(function () {
        finish(true);
      }).catch(function () {
        finish(fallbackQuestionCopy(payload));
      });
      return;
    }
    finish(fallbackQuestionCopy(payload));
  }

  function fallbackQuestionCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    var copied = false;
    try {
      copied = document.execCommand('copy') === true;
    } catch (e) {
      copied = false;
    }
    document.body.removeChild(ta);
    if (!copied) App.showToast('Failed to copy', 'error');
    return copied;
  }

  function downloadQuestionTxt(text) {
    var blob = new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'random-questions.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function shareQuestionResult() {
    var text = formatQuestionResults(lastQuestionValues);
    if (!text) return;
    if (typeof navigator.share === 'function') {
      Promise.resolve(navigator.share({
        title: document.title,
        text: text,
        url: QUESTION_PAGE_URL
      })).catch(function (err) {
        if (err && err.name === 'AbortError') return;
        copyQuestionShareFallback(text, shareButton);
      });
      return;
    }
    copyQuestionShareFallback(text, shareButton);
  }

  function valuesForSlug() {
    if (slug === 'random-question-generator') return drawQuestionBatch(requestedQuestionCount());
    if (slug === 'would-you-rather-generator') return [RandomEngine.randomPick(promptPool('wouldYouRather'))];
    if (slug === 'never-have-i-ever-generator') return drawNeverHaveIEver();
    if (slug === 'truth-or-dare-generator') return drawTruthOrDare();
    if (slug === 'random-noun-generator' || slug === 'random-adjective-generator') {
      var count = Number(document.getElementById('result-count').value);
      var unique = document.getElementById('unique-results').checked;
      var pool = slug === 'random-noun-generator' ? data.nouns : data.adjectives;
      var values = pickMany(pool, count, unique);
      if (slug === 'random-adjective-generator' && document.getElementById('adjective-mode').value === 'pair') {
        values = values.map(function (value) { return value + ' ' + RandomEngine.randomPick(pairNouns); });
      }
      return values;
    }
    if (slug === 'random-card-picker') {
      var cardCount = requestedCardCount();
      if (cardCount === null) {
        App.showToast('Choose 1 to 13 cards.', 'error');
        return null;
      }
      if (document.getElementById('card-replacement').checked) return pickMany(allCards(), cardCount, false);
      if (deck.length < cardCount) {
        App.showToast('Reset the deck or choose fewer cards.', 'error');
        return null;
      }
      var drawn = deck.splice(0, cardCount);
      updateDeckStatus();
      return drawn;
    }
    if (slug === 'random-decision-maker') {
      var options = document.getElementById('decision-options').value.split(/\r?\n/).map(function (value) { return value.trim(); }).filter(Boolean);
      if (options.length < 2) {
        App.showToast('Enter at least two options.', 'error');
        return null;
      }
      return [RandomEngine.randomPick(options)];
    }
    return null;
  }

  function cardParts(value) {
    if (value === 'Red Joker' || value === 'Black Joker') {
      return { joker: true, label: value, color: value === 'Red Joker' ? 'red' : 'black' };
    }
    var pieces = value.split(' of ');
    var rankName = pieces[0];
    var suit = pieces[1];
    var symbols = { Hearts: '\u2665', Diamonds: '\u2666', Clubs: '\u2663', Spades: '\u2660' };
    var shorts = { Ace: 'A', Jack: 'J', Queen: 'Q', King: 'K' };
    return {
      joker: false,
      label: value,
      rank: shorts[rankName] || rankName,
      symbol: symbols[suit] || '',
      color: suit === 'Hearts' || suit === 'Diamonds' ? 'red' : 'black'
    };
  }

  function cardCorner(rank, symbol) {
    var corner = document.createElement('span');
    corner.className = 'playing-card-corner';
    corner.setAttribute('aria-hidden', 'true');
    var rankEl = document.createElement('span');
    rankEl.className = 'playing-card-rank' + (rank.length > 1 ? ' is-wide' : '');
    rankEl.textContent = rank;
    var suitEl = document.createElement('span');
    suitEl.className = 'playing-card-suit playing-card-suit-sm';
    suitEl.textContent = symbol;
    corner.appendChild(rankEl);
    corner.appendChild(suitEl);
    return corner;
  }

  function renderPlayingCards(values) {
    var copyText = document.getElementById('card-copy-text');
    if (copyText) copyText.textContent = values.join(', ');
    resultContent.classList.add('has-playing-cards');
    var hand = document.createElement('div');
    hand.className = 'playing-card-hand';
    hand.setAttribute('role', 'list');
    values.forEach(function (value) {
      var parts = cardParts(value);
      var card = document.createElement('div');
      card.className = 'playing-card ' + parts.color + (parts.joker ? ' joker' : '');
      card.setAttribute('role', 'listitem');
      card.setAttribute('aria-label', value);
      if (parts.joker) {
        var mark = document.createElement('span');
        mark.className = 'playing-card-joker-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = parts.color === 'red' ? '\u2605' : '\u2606';
        var name = document.createElement('span');
        name.className = 'playing-card-joker-name';
        name.setAttribute('aria-hidden', 'true');
        name.textContent = parts.label;
        card.appendChild(mark);
        card.appendChild(name);
      } else {
        card.appendChild(cardCorner(parts.rank, parts.symbol));
        var pip = document.createElement('span');
        pip.className = 'playing-card-suit playing-card-suit-lg';
        pip.setAttribute('aria-hidden', 'true');
        pip.textContent = parts.symbol;
        card.appendChild(pip);
      }
      hand.appendChild(card);
    });
    resultContent.appendChild(hand);
  }

  function render(values) {
    resultContent.textContent = '';
    resultContent.classList.remove('has-playing-cards');
    if (slug === 'random-card-picker') {
      renderPlayingCards(values);
      return;
    }
    if (values.length === 1) {
      if (slug === 'random-question-generator') resultContent.classList.add('large');
      resultContent.textContent = values[0];
      return;
    }
    if (slug === 'random-question-generator') resultContent.classList.remove('large');
    var list = document.createElement('ol');
    list.className = slug === 'random-question-generator'
      ? 'generated-result-list generated-result-list--numbered'
      : 'generated-result-list';
    values.forEach(function (value) {
      var item = document.createElement('li');
      item.textContent = value;
      list.appendChild(item);
    });
    resultContent.appendChild(list);
  }

  function currentResultText() {
    if (slug === 'random-card-picker') {
      var copyText = document.getElementById('card-copy-text');
      if (copyText && copyText.textContent.trim()) return copyText.textContent.trim();
    }
    if (slug === 'random-question-generator') return formatQuestionResults(lastQuestionValues);
    return resultContent.textContent.trim();
  }

  function lookupNeverHaveIEverAdapter() {
    if (slug !== 'never-have-i-ever-generator') return null;
    var adapter = window.LetsRandomizeNeverHaveIEver;
    if (!adapter || typeof adapter !== 'object') return null;
    return adapter;
  }

  function neverHaveIEverCanonicalUrl() {
    var link = document.querySelector('link[rel="canonical"]');
    var href = link && link.href ? String(link.href) : '';
    href = href.split('#')[0].split('?')[0];
    return href || 'https://letsrandomize.org/tools/never-have-i-ever-generator/';
  }

  function execNeverHaveIEverCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    var copied = false;
    try { copied = document.execCommand('copy') === true; } catch (e) { copied = false; }
    document.body.removeChild(ta);
    return copied;
  }

  function ensureNeverHaveIEverManualCopy() {
    var wrap = document.getElementById('nhie-manual-copy-wrap');
    var box = document.getElementById('nhie-manual-copy');
    var label = document.getElementById('nhie-manual-copy-label');
    if (box) return { wrap: wrap, box: box, label: label };
    wrap = document.createElement('div');
    wrap.id = 'nhie-manual-copy-wrap';
    label = document.createElement('label');
    label.id = 'nhie-manual-copy-label';
    label.setAttribute('for', 'nhie-manual-copy');
    label.textContent = 'Copy this text manually';
    box = document.createElement('textarea');
    box.id = 'nhie-manual-copy';
    box.setAttribute('readonly', '');
    wrap.appendChild(label);
    wrap.appendChild(box);
    var display = document.getElementById('result-display');
    if (display && display.parentNode) display.parentNode.insertBefore(wrap, display.nextSibling);
    else document.body.appendChild(wrap);
    return { wrap: wrap, box: box, label: label };
  }

  function showNeverHaveIEverManualCopyFallback() {
    var prompt = currentResultText();
    if (!prompt) return;
    var els = ensureNeverHaveIEverManualCopy();
    if (els.label) els.label.textContent = 'Copy this text manually';
    els.box.value = prompt + '\n\n' + neverHaveIEverCanonicalUrl();
    if (els.wrap) els.wrap.hidden = false;
    try {
      els.box.focus();
      els.box.select();
    } catch (e) {}
  }

  function fallbackNeverHaveIEverShare() {
    var prompt = currentResultText();
    if (!prompt) return;
    var text = prompt + '\n\n' + neverHaveIEverCanonicalUrl();
    function afterCopy(ok) {
      if (ok) {
        App.showToast('Copied prompt and page link');
        return;
      }
      showNeverHaveIEverManualCopyFallback();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        Promise.resolve(navigator.clipboard.writeText(text)).then(function () {
          afterCopy(true);
        }).catch(function () {
          afterCopy(execNeverHaveIEverCopy(text));
        });
        return;
      } catch (e) {}
    }
    afterCopy(execNeverHaveIEverCopy(text));
  }

  function lookupTruthOrDareAdapter() {
    if (slug !== 'truth-or-dare-generator') return null;
    var adapter = window.LetsRandomizeTruthOrDare;
    if (!adapter || typeof adapter !== 'object') return null;
    return adapter;
  }

  function truthOrDareCanonicalUrl() {
    var link = document.querySelector('link[rel="canonical"]');
    var href = link && link.href ? String(link.href) : '';
    href = href.split('#')[0].split('?')[0];
    return href || 'https://letsrandomize.org/tools/truth-or-dare-generator/';
  }

  function showTruthOrDareManualCopyFallback() {
    var prompt = currentResultText();
    if (!prompt) return;
    var wrap = document.getElementById('tod-manual-copy-wrap');
    var box = document.getElementById('tod-manual-copy');
    var label = document.getElementById('tod-manual-copy-label');
    if (!box) return;
    if (label) label.textContent = 'Copy this text manually';
    box.value = prompt + '\n\n' + truthOrDareCanonicalUrl();
    if (wrap) wrap.hidden = false;
    try {
      box.focus();
      box.select();
    } catch (e) {}
  }

  function drawNeverHaveIEver() {
    var adapter = lookupNeverHaveIEverAdapter();
    if (adapter && typeof adapter.draw === 'function') {
      try {
        return adapter.draw();
      } catch (err) {
        try {
          if (typeof adapter.disableNoRepeat === 'function') adapter.disableNoRepeat();
        } catch (disableErr) {}
      }
    }
    var pool = promptPool('neverHaveIEver');
    if (!pool || !pool.length) return [];
    var picked = RandomEngine.randomPick(pool);
    return picked ? [picked] : [];
  }

  function hideOrMarkNeverHaveIEverManualCopy() {
    var wrap = document.getElementById('nhie-manual-copy-wrap');
    var label = document.getElementById('nhie-manual-copy-label');
    if (!wrap || wrap.hidden) return;
    wrap.hidden = true;
    if (label) label.textContent = 'Copy this text manually';
  }

  function notifyNeverHaveIEverGenerated(values) {
    if (slug !== 'never-have-i-ever-generator') return;
    var adapter = lookupNeverHaveIEverAdapter();
    if (!adapter || typeof adapter.afterGenerate !== 'function') {
      hideOrMarkNeverHaveIEverManualCopy();
      return;
    }
    try {
      adapter.afterGenerate(values);
    } catch (err) {
      hideOrMarkNeverHaveIEverManualCopy();
    }
  }

  function shareNeverHaveIEver() {
    if (!currentResultText()) return;
    var adapter = lookupNeverHaveIEverAdapter();
    if (adapter && typeof adapter.share === 'function') {
      try {
        adapter.share();
      } catch (err) {
        showNeverHaveIEverManualCopyFallback();
      }
      return;
    }
    fallbackNeverHaveIEverShare();
  }

  function drawTruthOrDare() {
    var adapter = lookupTruthOrDareAdapter();
    if (adapter && typeof adapter.draw === 'function') {
      try {
        return adapter.draw();
      } catch (err) {
        try {
          if (typeof adapter.disableNoRepeat === 'function') adapter.disableNoRepeat();
        } catch (disableErr) {}
      }
    }
    var pool = promptPool('truthOrDare');
    if (!pool || !pool.length) return [];
    var picked = RandomEngine.randomPick(pool);
    return picked ? [picked] : [];
  }

  function hideOrMarkTruthOrDareManualCopy() {
    var wrap = document.getElementById('tod-manual-copy-wrap');
    var label = document.getElementById('tod-manual-copy-label');
    if (!wrap || wrap.hidden) return;
    wrap.hidden = true;
    if (label) label.textContent = 'Copy this text manually';
  }

  function notifyTruthOrDareGenerated(values) {
    if (slug !== 'truth-or-dare-generator') return;
    var adapter = lookupTruthOrDareAdapter();
    if (!adapter || typeof adapter.afterGenerate !== 'function') {
      hideOrMarkTruthOrDareManualCopy();
      return;
    }
    try {
      adapter.afterGenerate(values);
    } catch (err) {
      hideOrMarkTruthOrDareManualCopy();
    }
  }

  function shareTruthOrDare() {
    if (!currentResultText()) return;
    var adapter = lookupTruthOrDareAdapter();
    if (adapter && typeof adapter.share === 'function') {
      try {
        adapter.share();
      } catch (err) {
        showTruthOrDareManualCopyFallback();
      }
      return;
    }
    showTruthOrDareManualCopyFallback();
  }

  function generate() {
    var values = valuesForSlug();
    if (!values || !values.length) return;
    App.animateGenerate(button);
    render(values);
    resultDisplay.style.display = '';
    App.flashResult(resultDisplay);
    if (slug === 'random-question-generator') {
      lastQuestionValues = values.slice();
      syncQuestionCopyLabel();
      App.addToHistory(historyQuestionResults(values), 2000);
    } else {
      App.addToHistory(values.join(', '));
    }
    App.trackToolUse();
    notifyTruthOrDareGenerated(values);
    notifyNeverHaveIEverGenerated(values);
    if (slug === 'random-decision-maker') afterDecisionPick(values[0]);
  }

  setupControls();
  button.addEventListener('click', generate);
  if (shareButton) {
    shareButton.addEventListener('click', function () {
      if (slug === 'random-decision-maker') shareDecisionResult();
      else if (slug === 'random-question-generator') shareQuestionResult();
      else if (slug === 'truth-or-dare-generator') shareTruthOrDare();
      else if (slug === 'never-have-i-ever-generator') shareNeverHaveIEver();
      else App.shareResult(currentResultText());
    });
  }
  if (slug === 'random-question-generator') {
    var copyBtn = document.getElementById('copy-btn');
    var exportBtn = document.getElementById('export-txt-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = formatQuestionResults(lastQuestionValues);
        if (!text) return;
        syncQuestionCopyLabel();
        copyQuestionText(text, copyBtn, function (ok) {
          if (!ok) return;
          App.trackEvent('copy_result_clicked', {
            tool_name: 'random_question_generator',
            copy_target: lastQuestionValues.length > 1 ? 'question-batch' : 'result-content'
          });
          setTimeout(syncQuestionCopyLabel, 1500);
        });
      });
    }
    if (exportBtn) {
      exportBtn.addEventListener('click', function () {
        var text = formatQuestionResults(lastQuestionValues);
        if (!text) return;
        downloadQuestionTxt(text);
        App.trackEvent('export_result_clicked', {
          tool_name: 'random_question_generator',
          export_format: 'txt'
        });
      });
    }
  }
})();
