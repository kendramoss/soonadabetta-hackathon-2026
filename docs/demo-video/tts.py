# Loads the Kokoro voice model that setup.sh downloads.
import os
import sherpa_onnx as s
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models/kokoro-multi-lang-v1_0/')
T = s.OfflineTts(s.OfflineTtsConfig(model=s.OfflineTtsModelConfig(kokoro=s.OfflineTtsKokoroModelConfig(
    model=d+'model.onnx', voices=d+'voices.bin', tokens=d+'tokens.txt', data_dir=d+'espeak-ng-data',
    lexicon=d+'lexicon-us-en.txt', dict_dir=d+'dict'), num_threads=2)))
