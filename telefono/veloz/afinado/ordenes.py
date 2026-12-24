"""Órdenes de ahora (nombres propios, cifras, inglés) con Piper. carlfm no se usó en el entrenamiento."""
import json,wave,pathlib,numpy as np
from piper import PiperVoice
from piper.config import SynthesisConfig
F="""Enciende la luz del salón.
Apaga la tele de la sala.
Abre la puerta del garaje.
Pon el aire a veintidós grados.
¿Qué tiempo hace mañana en la costa?
Manda un WhatsApp a mi hermano y dile que llego tarde.
Pon Spotify en el altavoz de la cocina.
¿Qué tengo mañana en el calendario?
Apunta en la lista de la compra leche, huevos y pan.
Recuérdame llamar al dentista a las cinco y media.
¿Cuánto falta para llegar a casa?
Baja la persiana de mi habitación.
Pon un temporizador de diez minutos.
¿Ha llegado algún correo de la universidad?
Descarga la última temporada de esa serie en Jellyfin.
¿Está encendido el ordenador?
Jarvis, ¿me oyes?
Buenos días, Jarvis, ¿qué hay de nuevo?
Llama a mi madre.
¿Hay sitio en el parking de la universidad?
Crea un evento el viernes a las siete de la tarde.
¿Cómo quedó el partido de ayer?
Pon la alarma a las seis y cuarto.
Sube el volumen un poco.
¿Qué dice el último mensaje del grupo?
Cancela la cita del lunes.
Pregúntale a Claude cómo va el pull request.
Reinicia el router del despacho.
¿Cuántos pasos llevo hoy?
Busca en Google el horario del gimnasio.
Pon Netflix en la tele.
Dile al entrenador que hoy no puedo entrenar.
¿A qué hora sale el metro al centro?
Cierra el portón cuando salga.
Borra el último recordatorio.
¿Quién ha llamado al timbre?
Quiero que me avises cuando acabe la lavadora.
Pon música tranquila.
Lee el mensaje de mi hermana.
Déjalo, ya lo hago yo.""".split("\n")
O=pathlib.Path("/w/onnx/banco/ordenes"); O.mkdir(parents=True,exist_ok=True); M=[]
for v in ("es_ES-carlfm-x_low","es_ES-davefx-medium","es_ES-sharvard-medium","es_ES-jarvis529-medium"):
    p=PiperVoice.load(f"/modelos/piper/{v}.onnx")
    for i,t in enumerate(F):
        n=f"{v}_{i:02d}"
        with wave.open(str(O/f"{n}.wav"),"wb") as w: p.synthesize_wav(t,w,syn_config=SynthesisConfig(speaker_id=1 if "sharvard" in v else None))
        M.append(dict(n=n,voz=v,ref=t))
json.dump(M,open(O.parent/"ordenes.json","w"),ensure_ascii=False); print(len(M))
